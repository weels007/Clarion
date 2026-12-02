/** The desk client: one read client, one write client per wallet. */

import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionHashVariant, TransactionStatus } from "genlayer-js/types";
import type {
  CalldataEncodable,
  GenLayerTransaction,
  TransactionHash,
} from "genlayer-js/types";
import { getProvider } from "./wallet";

/**
 * Hard-set on purpose. The deployed address lives in the repository, never in
 * the environment; `scripts/record-address.mjs` rewrites this line after a live
 * Studionet run.
 */
export const CONTRACT_ADDRESS = "0x69E21898807e3321Ed7D9B88eBE35eBe156aC526";

export const IS_DEPLOYED = !/^0x0{40}$/i.test(CONTRACT_ADDRESS);

export const REFRESH_MS = 15_000;

/**
 * The fee posture each call is funded with. Studionet is on the fee-aware
 * consensus line, where a write without a fee budget is rejected before it is
 * sent; unused budget is refunded when the transaction finalizes.
 *
 * The allocation is a phase timeout in seconds and the node accepts 30 to 600
 * only, so a review is funded at the ceiling: it runs a real web fetch and a
 * real model call on the leader and on every validator.
 */
const LIGHT_ALLOCATION = {
  leaderTimeunitsAllocation: 125n,
  validatorTimeunitsAllocation: 250n,
};
const REVIEW_ALLOCATION = {
  leaderTimeunitsAllocation: 600n,
  validatorTimeunitsAllocation: 600n,
};

const HEAVY_METHODS = new Set(["review_answer", "withdraw"]);

export type DeskClient = ReturnType<typeof createClient>;

type ClientConfigArgument = Parameters<typeof createClient>[0];

/** Reads never need an account and never open the wallet. */
export const readClient = createClient({ chain: studionet });

const writers = new Map<string, DeskClient>();

export function writerFor(account: string): DeskClient {
  const key = account.toLowerCase();
  const cached = writers.get(key);
  if (cached !== undefined) {
    return cached;
  }
  // The client is built with the wallet address and the injected provider: the
  // wallet signs, so the SDK never holds a key. Writes must not carry an
  // `account` of their own, or the SDK tries to sign with a bare address and
  // fails with `undefined hex value of 20 bytes`.
  const config = {
    chain: studionet,
    account: account as `0x${string}`,
    provider: getProvider() ?? undefined,
  } as unknown as ClientConfigArgument;
  const client = createClient(config);
  writers.set(key, client);
  return client;
}

function asTxHash(hash: string): TransactionHash {
  return hash as unknown as TransactionHash;
}

/**
 * Every read goes through one queue. A page asks for a whole board at once, so
 * an unpaced `Promise.all` of dozens of `gen_call` requests is exactly what the
 * Studionet RPC answers with `429 Too Many Requests`; here at most three are in
 * flight, the same call asked twice in one pass is shared, and a rate-limited
 * read is retried with a jittered backoff instead of surfacing as an error.
 */
const MAX_READS_IN_FLIGHT = 2;
const RATE_LIMIT_RETRIES = 3;
const RATE_LIMIT_BASE_MS = 750;
/**
 * One read per key per refresh window, shared by every page and every hook, so
 * a page switch reuses the read the desk just made instead of reading the whole
 * board again. Nothing older than the window is ever served, because that is the
 * freshness the desk promises anyway.
 */
const READ_TTL_MS = REFRESH_MS;

type ReadJob = {
  key: string;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

let readsInFlight = 0;
const readQueue: ReadJob[] = [];
const sharedReads = new Map<string, Promise<unknown>>();
const cachedReads = new Map<string, { at: number; value: unknown }>();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function readKey(functionName: string, args: CalldataEncodable[]): string {
  const parts = args.map((arg) => (typeof arg === "bigint" ? arg.toString() : String(arg)));
  return functionName + "|" + parts.join("\u0000");
}

/** viem reports a 429 in `status`, in the message, or in the HTTP body. */
function isRateLimited(error: unknown): boolean {
  if (error === null || error === undefined) {
    return false;
  }
  if (typeof error === "string") {
    return /rate limit|too many requests|\b429\b/i.test(error);
  }
  const record = error as Record<string, unknown>;
  const status = record.status ?? record.code;
  if (status === 429 || status === "429") {
    return true;
  }
  for (const key of ["name", "message", "shortMessage", "details", "body"]) {
    const value = record[key];
    if (typeof value === "string" && /rate limit|too many requests|\b429\b/i.test(value)) {
      return true;
    }
  }
  if (record.cause !== undefined && record.cause !== error) {
    return isRateLimited(record.cause);
  }
  return false;
}

async function readWithRetry(run: () => Promise<unknown>): Promise<unknown> {
  let attempt = 0;
  for (;;) {
    try {
      return await run();
    } catch (error) {
      attempt += 1;
      if (attempt > RATE_LIMIT_RETRIES || !isRateLimited(error)) {
        throw error;
      }
      // Jittered, so a second tab does not retry on the same tick.
      await delay(RATE_LIMIT_BASE_MS * 2 ** (attempt - 1) + Math.random() * 400);
    }
  }
}

function pumpReads(): void {
  while (readsInFlight < MAX_READS_IN_FLIGHT && readQueue.length > 0) {
    const job = readQueue.shift();
    if (job === undefined) {
      return;
    }
    readsInFlight += 1;
    void (async () => {
      try {
        job.resolve(await readWithRetry(job.run));
      } catch (error) {
        job.reject(error);
      } finally {
        readsInFlight -= 1;
        sharedReads.delete(job.key);
        pumpReads();
      }
    })();
  }
}

function queuedRead(key: string, run: () => Promise<unknown>): Promise<unknown> {
  const running = sharedReads.get(key);
  if (running !== undefined) {
    return running;
  }
  const promise = new Promise<unknown>((resolve, reject) => {
    readQueue.push({ key, run, resolve, reject });
    pumpReads();
  });
  sharedReads.set(key, promise);
  return promise;
}

export async function readDesk(
  functionName: string,
  args: CalldataEncodable[] = [],
  fresh = false,
): Promise<unknown> {
  if (!IS_DEPLOYED) {
    throw new Error("This build has no deployed desk address yet.");
  }
  const key = readKey(functionName, args);
  if (!fresh) {
    const cached = cachedReads.get(key);
    if (cached !== undefined && Date.now() - cached.at < READ_TTL_MS) {
      return cached.value;
    }
  }
  const value = await queuedRead(key, () =>
    readClient.readContract({
      address: CONTRACT_ADDRESS as `0x${string}`,
      functionName,
      args,
      transactionHashVariant: TransactionHashVariant.LATEST_NONFINAL,
    }),
  );
  cachedReads.set(key, { at: Date.now(), value });
  return value;
}

export async function writeDesk(input: {
  account: string;
  functionName: string;
  args?: CalldataEncodable[];
  value?: bigint;
}): Promise<string> {
  const client = writerFor(input.account);
  const estimate = await client.estimateTransactionFees(
    HEAVY_METHODS.has(input.functionName) ? REVIEW_ALLOCATION : LIGHT_ALLOCATION,
  );
  // A write changes the desk, so nothing read before it may be served again.
  cachedReads.clear();
  const hash = await client.writeContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    functionName: input.functionName,
    args: input.args,
    value: input.value ?? 0n,
    fees: {
      distribution: estimate.distribution,
      feeValue: estimate.feeValue,
    },
  });
  if (typeof hash !== "string" || !hash.startsWith("0x")) {
    throw new Error("Studionet did not return a transaction hash.");
  }
  return hash;
}

/** Slow writes are normal here: a review runs real web plus real model work. */
export async function waitForDesk(hash: string): Promise<GenLayerTransaction> {
  return readClient.waitForTransactionReceipt({
    hash: asTxHash(hash),
    status: TransactionStatus.ACCEPTED,
    interval: 5_000,
    retries: 120,
  });
}
