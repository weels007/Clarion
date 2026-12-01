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
export const CONTRACT_ADDRESS = "0x4DdE65211f9a85338eD4d968EcD48d608af8eB0F";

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

export async function readDesk(
  functionName: string,
  args: CalldataEncodable[] = [],
): Promise<unknown> {
  if (!IS_DEPLOYED) {
    throw new Error("This build has no deployed desk address yet.");
  }
  return (await readClient.readContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    functionName,
    args,
    transactionHashVariant: TransactionHashVariant.LATEST_NONFINAL,
  })) as unknown;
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
