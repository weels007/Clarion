#!/usr/bin/env node
/**
 * Deploy Clarion to Studionet and drive the real desk lifecycle against real
 * validators, with two real test wallets.
 *
 * What it proves, in order:
 *   1. the contract deploys, and its code really exists at the reported address
 *      (a broken deploy leaves a Ghost, whose writes are silent no-ops);
 *   2. wallet A asks a question about a real public page, locking a reward;
 *   3. wallet B answers it with that page;
 *   4. a review runs the real web fetch and the real model path;
 *   5. the winner's credit is read back, and `withdraw` clears it;
 *   6. with `refund_check`, two questions opened at the one hour minimum
 *      deadline: a close over a timely answer is refused inside the seven-day
 *      review grace, that answer is still reviewed and paid after the deadline,
 *      and the unanswered question expires and refunds its asker.
 *
 * Wallets come from CLARION_TESTER1_KEYSTORE / CLARION_TESTER1_PASSWORD and the
 * TESTER2 pair, or from wallet/<name>-keystore.json + wallet/<name>.password
 * (WALLET_DIR overrides the folder). No key is ever printed.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";
import { createAccount, createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import {
  ExecutionResult,
  TransactionHashVariant,
  TransactionStatus,
} from "genlayer-js/types";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const POLL_MS = 10_000;
const MAX_POLLS = 60;
const GEN = 10n ** 18n;

const QUESTION = "What does the example.com page say this domain is for?";
const RULE =
  "The page must state that this domain is for use in illustrative examples in documents.";
const CLAIM = "The domain is for use in illustrative examples in documents.";
const SOURCE_URL = "https://example.com";

function note(message) {
  console.log(`\n[clarion] ${message}`);
}

function readConfig() {
  const env = process.env;
  return {
    walletDir: env.WALLET_DIR ?? path.join(ROOT, "wallet"),
    reward: GEN,
    refundCheck: env.CLARION_REFUND_CHECK === "1",
    hardening: env.CLARION_HARDENING === "1",
    guards: env.CLARION_GUARDS === "1",
  };
}

async function loadKeystore(name) {
  const upper = name.toUpperCase();
  const secretJson = process.env[`CLARION_${upper}_KEYSTORE`];
  const secretPassword = process.env[`CLARION_${upper}_PASSWORD`];
  if (
    typeof secretJson === "string" &&
    secretJson.trim().length > 0 &&
    typeof secretPassword === "string"
  ) {
    return { keystore: secretJson, password: secretPassword, source: `secret ${upper}` };
  }

  const dir = process.env.WALLET_DIR ?? path.join(ROOT, "wallet");
  const keystorePath = path.join(dir, `${name}-keystore.json`);
  const passwordPath = path.join(dir, `${name}.password`);
  if (existsSync(keystorePath) && existsSync(passwordPath)) {
    return {
      keystore: await readFile(keystorePath, "utf8"),
      password: (await readFile(passwordPath, "utf8")).trim(),
      source: keystorePath,
    };
  }

  throw new Error(
    `No keystore for ${name}. Add repository secrets CLARION_${upper}_KEYSTORE and ` +
      `CLARION_${upper}_PASSWORD, or place ${keystorePath} and ${passwordPath} on this machine.`,
  );
}

async function loadWallet(name) {
  const loaded = await loadKeystore(name);
  const wallet = await Wallet.fromEncryptedJson(loaded.keystore, loaded.password);
  const client = createClient({
    chain: studionet,
    account: createAccount(wallet.privateKey),
  });
  note(`${name} ready: ${wallet.address} (keystore from ${loaded.source})`);
  return { name, address: wallet.address, client };
}

/**
 * Best-effort balance report. The GenLayer RPC passes eth_* calls through, but
 * a refused balance read must never be what stops a live run, so this only
 * logs unless the reward itself cannot be covered.
 */
async function reportBalance(wallet, reward) {
  let balance;
  try {
    balance = await wallet.client.getBalance({ address: wallet.address });
    note(`${wallet.name} balance: ${balance / GEN} GEN`);
  } catch (error) {
    note(`${wallet.name} balance: could not be read (${error.message})`);
    return;
  }
  if (balance < reward) {
    throw new Error(
      `${wallet.name} holds ${balance} wei, less than the ${reward} wei reward. ` +
        "Top it up from the Studionet faucet and run this again.",
    );
  }
}

/**
 * A settled transaction can still have failed to execute, and a deploy that
 * failed to execute leaves nothing at the address it names. Only
 * FINISHED_WITH_RETURN counts as success.
 */
function executionState(receipt) {
  const status = receipt?.statusName ?? receipt?.status;
  const execution = receipt?.txExecutionResultName ?? receipt?.txExecutionResult;
  const ok =
    execution === ExecutionResult.FINISHED_WITH_RETURN ||
    execution === "FINISHED_WITH_RETURN" ||
    execution === 1;
  return { status, execution, ok };
}

/**
 * One result-code byte followed by the contract's own words. The node serves
 * that as base64 over its JSON API and as hex elsewhere, so both are tried, and
 * only a payload with a real word in it counts.
 */
function decodeTextPayload(value) {
  if (typeof value !== "string" || value.trim() === "") {
    return "";
  }
  const text = value.trim();
  // A payload that already reads as words is the message itself.
  if (/[A-Za-z]{2,}[ \t]+[A-Za-z]{2,}/.test(text)) {
    return text.slice(0, 600);
  }
  const payloads = [];
  if (text.startsWith("0x")) {
    try {
      payloads.push(Buffer.from(text.slice(2), "hex"));
    } catch {
      // not hex, fall through to base64
    }
  }
  try {
    payloads.push(Buffer.from(text, "base64"));
  } catch {
    // not base64 either
  }
  for (const bytes of payloads) {
    if (bytes.length === 0) {
      continue;
    }
    const body = bytes[0] === 1 || bytes[0] === 2 ? bytes.subarray(1) : bytes;
    const decoded = body.toString("utf8").replace(/[^\x20-\x7e\n]+/g, " ").trim();
    if (/[A-Za-z]{3,}/.test(decoded)) {
      return decoded.slice(0, 600);
    }
  }
  return "";
}

/**
 * The message a leader receipt carries. The node serves `result` as text, and
 * the SDK hands it over already decoded, as an object. Both shapes are read,
 * and only a payload with a real word in it counts.
 */
function receiptReason(value) {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return decodeTextPayload(value);
  }
  if (typeof value !== "object") {
    return "";
  }
  for (const key of [
    "message",
    "error",
    "user_error",
    "reason",
    "msg",
    "text",
    "detail",
    "payload",
    "data",
  ]) {
    const candidate = value[key];
    if (typeof candidate === "string" && /[A-Za-z]{3,}/.test(candidate)) {
      const decoded = decodeTextPayload(candidate);
      return decoded !== "" ? decoded : candidate.trim().slice(0, 600);
    }
  }
  try {
    const text = JSON.stringify(value).replace(/[^\x20-\x7e\n]+/g, " ").trim();
    return /[A-Za-z]{3,}/.test(text) ? text.slice(0, 240) : "";
  } catch {
    return "";
  }
}

/**
 * Print the executor's own words for a transaction that did not succeed.
 *
 * `gen_dbg_traceTransaction` is the documented way to get them, but it lives in
 * the `genlayer_debug` group, which the docs say is disabled by default and
 * which Studionet does not serve. The refusal is on-chain anyway: the full
 * receipt carries each leader receipt's `result`, and that is base64 of the
 * message the contract raised.
 */
async function failureNote(client, hash) {
  let found = "";

  try {
    const trace = await client.debugTraceTransaction({ hash });
    const stderr = typeof trace?.stderr === "string" ? trace.stderr.trim() : "";
    if (stderr !== "") {
      note(`stderr: ${stderr.slice(0, 600)}`);
      found = stderr;
    }
    return found;
  } catch (error) {
    note(`no debug trace on this node: ${firstLine(error)}`);
  }

  let transaction = null;
  try {
    transaction = await client.waitForTransactionReceipt({
      hash,
      waitUntil: "decided",
      fullTransaction: true,
    });
  } catch (error) {
    note(`the full receipt could not be read: ${firstLine(error)}`);
  }

  // A diagnostic must never be able to hide the fact that the desk refused:
  // everything below is contained, and anything that throws is reported.
  try {
    const receipts = transaction?.consensus_data?.leader_receipt ?? [];
    if (receipts.length === 0) {
      note("the full receipt carries no leader receipt");
      return found;
    }
    for (const receipt of receipts) {
      const reason = receiptReason(receipt?.result);
      if (reason !== "") {
        note(`the desk said: ${reason}`);
        if (found === "") {
          found = reason;
        }
      } else {
        note(
          `a leader result could not be read as text: keys=${Object.keys(receipt ?? {}).join(",")} ` +
            `result=${JSON.stringify(receipt?.result)?.slice(0, 120)}`,
        );
      }
    }
  } catch (error) {
    note(`reading the leader receipt threw: ${firstLine(error)}`);
  }
  return found;
}

async function waitFor(client, hash, label) {
  const receipt = await client.waitForTransactionReceipt({
    hash,
    waitUntil: "decided",
    interval: POLL_MS,
    retries: MAX_POLLS,
  });
  const state = executionState(receipt);
  if (!state.ok) {
    note(`${label}: status=${state.status} execution=${state.execution}`);
    const detail = await failureNote(client, hash);
    throw new Error(
      `${label}: the transaction did not execute successfully (tx ${hash})` +
        (detail === "" ? "" : ` — ${detail}`),
    );
  }
  console.log(`[clarion] ${label}: decided (${hash})`);
  return receipt;
}

/**
 * The deploy has to be finalized before the node will serve its code: a
 * decided-but-not-final transaction is not visible to `gen_getContractCode`,
 * which is the check that catches a Ghost deploy.
 *
 * The wait is explicit (ten seconds a poll, up to ten minutes) because
 * `waitForFinalization` uses its own, shorter, retry budget and a busy
 * Studionet can leave a deploy pending well past it.
 */
async function waitForFinal(client, hash, label) {
  let receipt;
  try {
    receipt = await client.waitForTransactionReceipt({
      hash,
      waitUntil: "finalized",
      interval: POLL_MS,
      retries: MAX_POLLS,
    });
  } catch (error) {
    if (typeof client.waitForFinalization !== "function") {
      throw error;
    }
    note(`waiting through waitForFinalization instead: ${firstLine(error)}`);
    receipt = await client.waitForFinalization({ hash });
  }
  const state = executionState(receipt);
  if (!state.ok) {
    note(`${label}: status=${state.status} execution=${state.execution}`);
    const detail = await failureNote(client, hash);
    throw new Error(
      `${label}: the transaction did not execute successfully (tx ${hash})` +
        (detail === "" ? "" : ` — ${detail}`),
    );
  }
  console.log(`[clarion] ${label}: finalized (${hash})`);
  return receipt;
}

/** Retry a read that the node may not serve yet, e.g. right after finalization. */
async function retry(label, attempts, delayMs, probe) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await probe();
    } catch (error) {
      last = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw last;
}

/** The first line of an error, so a log stays readable. */
function firstLine(error) {
  const text = error instanceof Error ? error.message : String(error);
  const [line] = text.split("\n");
  return line.trim();
}

/** Print a value from the node, bigints and all, bounded so a log stays short. */
function dump(label, value) {
  try {
    const text = JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? `${item}n` : item,
    );
    note(`${label}: ${text === undefined ? "undefined" : text.slice(0, 1200)}`);
  } catch (error) {
    note(`${label}: could not be serialised (${firstLine(error)})`);
  }
}

/**
 * Studionet runs the fee-aware consensus line, where a deploy or a write
 * without a fee budget is rejected before it is sent. Unused budget is
 * refunded at finalization.
 *
 * The allocation is a phase timeout in seconds, and the node only accepts
 * 30 to 600: asking for more is rejected with PhaseTimeoutOutOfBounds. A
 * review gets the whole ten minutes, because it runs a real web fetch and a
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

async function feePreset(wallet, method) {
  const estimate = await wallet.client.estimateTransactionFees(
    HEAVY_METHODS.has(method) ? REVIEW_ALLOCATION : LIGHT_ALLOCATION,
  );
  return {
    distribution: estimate.distribution,
    feeValue: estimate.feeValue,
  };
}

async function write(wallet, contractAddress, method, args, value, label) {
  const amount = typeof value === "bigint" ? value : 0n;
  note(`${wallet.name} → ${method}${amount > 0n ? ` (value ${amount / GEN} GEN)` : ""}`);
  const fees = await feePreset(wallet, method);
  const hash = await wallet.client.writeContract({
    address: contractAddress,
    functionName: method,
    args,
    value: amount,
    fees,
  });
  if (typeof hash !== "string" || !hash.startsWith("0x")) {
    throw new Error(`${method} did not return a transaction hash`);
  }
  await waitFor(wallet.client, hash, label);
  return hash;
}

async function readRaw(
  client,
  contractAddress,
  functionName,
  args = [],
  variant = TransactionHashVariant.LATEST_NONFINAL,
) {
  return client.readContract({
    address: contractAddress,
    functionName,
    args,
    transactionHashVariant: variant,
  });
}

function parseJson(value, label) {
  if (typeof value !== "string") {
    throw new Error(`${label} did not return JSON text`);
  }
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${label} returned text that is not JSON: ${value.slice(0, 120)}`);
  }
}

async function readJson(client, contractAddress, functionName, args, label) {
  return parseJson(await readRaw(client, contractAddress, functionName, args), label);
}

async function waitForCondition(label, attempts, probe) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const value = await probe();
    if (value !== null && value !== undefined && value !== false) {
      return value;
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
  throw new Error(`${label}: condition never became true`);
}

/**
 * Every address the deploy transaction could be describing, exactly as the node
 * reports it. The casing is kept on purpose: the desk is looked up by the
 * string the node itself wrote, and a lowercased form of it can miss.
 */
function addressCandidates(...sources) {
  const found = [];
  const seen = new Set();
  const push = (value) => {
    if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
      return;
    }
    const key = value.toLowerCase();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    found.push(value);
  };
  for (const source of sources) {
    if (source === null || source === undefined) {
      continue;
    }
    push(source.data?.contractAddress);
    push(source.txDataDecoded?.contractAddress);
    push(source.contractAddress);
    push(source.recipient);
    push(source.to_address);
    for (const message of source.messages ?? []) {
      push(message?.recipient);
    }
  }
  return found;
}

async function deployDesk(tester1) {
  note("deploying contracts/clarion.py with the judge set to tester1");
  const code = await readFile(path.join(ROOT, "contracts", "clarion.py"), "utf8");
  const fees = await feePreset(tester1, "deploy_contract");
  const hash = await tester1.client.deployContract({
    code,
    args: [tester1.address],
    fees,
  });
  const receipt = await waitForFinal(tester1.client, hash, "deploy");

  let decoded = null;
  try {
    decoded = await tester1.client.getTransaction({ hash });
  } catch (error) {
    note(`the deploy transaction could not be decoded again: ${firstLine(error)}`);
  }

  const candidates = addressCandidates(receipt, decoded);
  note(`deploy address candidates: ${candidates.join(", ") || "(none)"}`);
  dump("deploy receipt", receipt);
  dump("decoded deploy transaction", decoded);
  try {
    const recent = await tester1.client.request({
      method: "sim_getTransactionsForAddress",
      params: [tester1.address, "from"],
    });
    if (Array.isArray(recent)) {
      note(`recent transactions from tester1: ${recent.length}`);
      for (const item of recent.slice(-2).reverse()) {
        dump("recent transaction", item);
      }
    } else {
      dump("recent transactions", recent);
    }
  } catch (error) {
    note(`sim_getTransactionsForAddress unavailable: ${firstLine(error)}`);
  }
  if (candidates.length === 0) {
    throw new Error(
      `The deploy transaction names no address. Fields: ${Object.keys(receipt ?? {}).join(", ")}`,
    );
  }

  // The proof that the desk really exists: it answers with the judge that the
  // constructor was given. A Ghost answers nothing, and its writes are silent
  // no-ops, so this is the check that must not be skipped. Both read variants
  // are tried, because the node registers a fresh contract in its final state.
  const variants = [
    TransactionHashVariant.LATEST_NONFINAL,
    TransactionHashVariant.LATEST_FINAL,
  ];
  let address = null;
  for (const candidate of candidates) {
    for (const variant of variants) {
      try {
        const judge = await retry(`judge at ${candidate} (${variant})`, 6, 10_000, () =>
          readRaw(tester1.client, candidate, "get_judge", [], variant),
        );
        if (typeof judge === "string" && judge.toLowerCase() === tester1.address.toLowerCase()) {
          address = candidate;
          note(`${candidate} answers as the desk on ${variant}`);
          break;
        }
        note(`${candidate} (${variant}): the judge is ${judge}, not tester1`);
      } catch (error) {
        note(`${candidate} (${variant}): ${firstLine(error)}`);
      }
    }
    if (address !== null) {
      break;
    }
    // Two more signals, because a node can answer the schema for a contract
    // whose gen_call lookup disagrees: the plain form and the object form.
    for (const form of ["plain", "object"]) {
      try {
        const params = form === "plain" ? [candidate] : [{ address: candidate }];
        const schema = await tester1.client.request({
          method: "gen_getContractSchema",
          params,
        });
        note(
          `${candidate}: schema (${form} form) answers with ` +
            `${Object.keys(schema?.methods ?? {}).length} methods`,
        );
      } catch (error) {
        note(`${candidate}: schema (${form} form): ${firstLine(error)}`);
      }
    }
  }

  if (address === null) {
    throw new Error(
      "No candidate address answered as the desk. A deploy that leaves a Ghost would look " +
        "exactly like this, so this run stops here.",
    );
  }
  note(`the desk answers at ${address}, with tester1 as its judge`);

  try {
    const deployedCode = await tester1.client.getContractCode(address);
    if (typeof deployedCode === "string" && deployedCode.includes("class Clarion")) {
      note("code check: class Clarion is stored at that address");
    } else {
      note("code check: the node returned unexpected code for that address");
    }
  } catch (error) {
    note(`code check unavailable on this node: ${firstLine(error)}`);
  }

  return { address, hash };
}

async function askAndAnswer(tester1, tester2, address, reward) {
  const before = Number(await readRaw(tester1.client, address, "get_question_count"));
  const deadline = Math.floor(Date.now() / 1000) + 60 * 60 + 600;

  await write(
    tester1,
    address,
    "ask_question",
    [QUESTION, RULE, deadline],
    reward,
    "ask",
  );

  const questionId = await waitForCondition("the new question", 10, async () => {
    const count = Number(await readRaw(tester1.client, address, "get_question_count"));
    return count > before ? `q-${count}` : null;
  });
  note(`question opened: ${questionId}`);

  const question = await readJson(
    tester1.client,
    address,
    "get_question_json",
    [questionId],
    `${questionId} json`,
  );
  if (question === null || question.status !== "OPEN") {
    throw new Error(`${questionId} is not open after being asked`);
  }
  if (question.reward !== String(reward)) {
    throw new Error(`${questionId} locked ${question.reward} wei, expected ${reward}`);
  }

  await write(
    tester2,
    address,
    "answer_question",
    [questionId, CLAIM, SOURCE_URL],
    null,
    "answer",
  );

  const answer = await waitForCondition("the answer", 10, async () => {
    const record = await readJson(
      tester1.client,
      address,
      "get_answer_json",
      [questionId, 0],
      "answer json",
    );
    return record === null ? null : record;
  });
  if (answer.status !== "SUBMITTED") {
    throw new Error(`The answer is ${answer.status}, expected SUBMITTED`);
  }
  if (answer.answerer.toLowerCase() !== tester2.address.toLowerCase()) {
    throw new Error(`The answer was filed by ${answer.answerer}, expected ${tester2.address}`);
  }

  return { questionId, deadline };
}

async function reviewAnswer(tester1, address, questionId) {
  note("reviewing the answer: real web fetch plus real model, through validators");
  await write(tester1, address, "review_answer", [questionId, 0], null, "review");

  const answer = await waitForCondition("a verdict", 12, async () => {
    const record = await readJson(
      tester1.client,
      address,
      "get_answer_json",
      [questionId, 0],
      "answer json",
    );
    return record !== null && record.status !== "SUBMITTED" ? record : null;
  });
  note(`verdict: ${answer.status} — ${answer.reason}`);
  return answer;
}

async function payAndWithdraw(tester1, tester2, address, questionId, reward) {
  const credit = await waitForCondition("the winner's credit", 10, async () => {
    const value = await readRaw(tester2.client, address, "get_credit_of", [tester2.address]);
    const amount = BigInt(String(value));
    return amount >= reward ? amount : null;
  });
  note(`winner credit: ${credit} wei`);
  if (credit !== reward) {
    throw new Error(`The winner holds ${credit} wei, expected exactly ${reward}`);
  }

  await write(tester2, address, "withdraw", [], null, "withdraw");

  const after = await waitForCondition("the cleared credit", 10, async () => {
    const value = await readRaw(tester2.client, address, "get_credit_of", [tester2.address]);
    return BigInt(String(value)) === 0n ? "cleared" : null;
  });
  note(`withdraw: ${after}`);

  const question = await readJson(
    tester2.client,
    address,
    "get_question_json",
    [questionId],
    "question json",
  );
  if (question.status !== "AWARDED") {
    throw new Error(`${questionId} is ${question.status} after a verified review`);
  }
  if (question.winner_index !== 0) {
    throw new Error(`${questionId} names winner ${question.winner_index}, expected 0`);
  }
}

async function hardeningChecks(tester1, tester2, address, questionId, reward) {
  note("hardening: a judged answer cannot be judged again, and a spent credit cannot be spent");

  let refused = false;
  try {
    await write(tester1, address, "review_answer", [questionId, 0], null, "second review");
  } catch (error) {
    refused = true;
    console.log(`[clarion] second review refused as expected: ${error.message}`);
  }
  if (!refused) {
    throw new Error("A second review of an awarded answer was accepted");
  }

  refused = false;
  try {
    await write(tester2, address, "withdraw", [], null, "second withdraw");
  } catch (error) {
    refused = true;
    console.log(`[clarion] second withdraw refused as expected: ${error.message}`);
  }
  if (!refused) {
    throw new Error("A second withdraw paid out again");
  }

  const stats = await readJson(tester1.client, address, "get_stats", [], "stats");
  if (stats.total_paid !== String(reward)) {
    throw new Error(`total_paid is ${stats.total_paid}, expected ${reward}`);
  }
  note(`stats after the award: ${JSON.stringify(stats)}`);
}

/**
 * The refund invariant, proven inside the fast run: a question nobody answers
 * is cancelled by its asker, the reward comes back as a credit, and the asker
 * withdraws it. Nothing here waits for a deadline.
 */
async function cancelAndRefund(tester1, address, reward) {
  note("refund path: a question nobody answers, cancelled by its asker");

  const beforeCredit = BigInt(
    String(await readRaw(tester1.client, address, "get_credit_of", [tester1.address])),
  );
  const deadline = Math.floor(Date.now() / 1000) + 3_600 + 120;

  await write(
    tester1,
    address,
    "ask_question",
    [
      "What does the example.com page say about illustrative examples?",
      RULE,
      deadline,
    ],
    reward,
    "ask (refund path)",
  );

  const questionId = await waitForCondition("the refund question", 10, async () => {
    const count = Number(await readRaw(tester1.client, address, "get_question_count"));
    return count >= 2 ? `q-${count}` : null;
  });
  note(`second question opened: ${questionId}`);

  await write(tester1, address, "cancel_question", [questionId], null, "cancel");

  const question = await readJson(
    tester1.client,
    address,
    "get_question_json",
    [questionId],
    "question json",
  );
  if (question.status !== "CANCELLED") {
    throw new Error(`${questionId} is ${question.status}, expected CANCELLED`);
  }
  note(`${questionId}: CANCELLED, ${question.note}`);

  const refunded = await waitForCondition("the refunded credit", 10, async () => {
    const value = await readRaw(tester1.client, address, "get_credit_of", [tester1.address]);
    const credit = BigInt(String(value));
    return credit >= beforeCredit + reward ? credit : null;
  });
  note(`refund credit: ${refunded} wei (it was ${beforeCredit})`);
  if (refunded !== beforeCredit + reward) {
    throw new Error(`The asker holds ${refunded} wei, expected ${beforeCredit + reward}`);
  }

  await write(tester1, address, "withdraw", [], null, "withdraw (refund)");
  const cleared = await waitForCondition("the cleared refund credit", 10, async () => {
    const value = await readRaw(tester1.client, address, "get_credit_of", [tester1.address]);
    return BigInt(String(value)) === 0n ? "cleared" : null;
  });
  note(`refund withdraw: ${cleared}`);
}

/**
 * One refused write: the desk must reject it, and the log keeps the reason.
 *
 * Only a transaction that settled and failed counts as a refusal: a write that
 * never settled (a timeout, a rejected fee, a transport error) proves nothing
 * about the desk, so it is re-raised instead of being counted as a guard.
 */
async function refusedWrite(wallet, address, method, args, value, why) {
  try {
    await write(wallet, address, method, args, value, `${method} refused (${why})`);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (!/tx 0x[0-9a-fA-F]{64}/.test(text)) {
      throw new Error(
        `The ${method} for "${why}" never settled, so it proves nothing about the desk: ${text}`,
      );
    }
    note(`refused as expected — ${why}: ${firstLine(error)}`);
    return;
  }
  throw new Error(`The desk accepted a ${method} that it must refuse: ${why}`);
}

/** Open a question and return its id and deadline. */
async function openQuestion(wallet, address, reward, question, rule, aheadSeconds, label) {
  const before = Number(await readRaw(wallet.client, address, "get_question_count"));
  const deadline = Math.floor(Date.now() / 1000) + aheadSeconds;
  await write(wallet, address, "ask_question", [question, rule, deadline], reward, label);
  const questionId = await waitForCondition("the new question", 10, async () => {
    const count = Number(await readRaw(wallet.client, address, "get_question_count"));
    return count > before ? `q-${count}` : null;
  });
  note(`${label}: ${questionId}`);
  return { questionId, deadline };
}

async function readAnswer(wallet, address, questionId, index) {
  return readJson(wallet.client, address, "get_answer_json", [questionId, index], "answer json");
}

/**
 * The adversarial and integration cases, driven against the deployed contract
 * rather than against a mocked runner: every guard here is refused by the
 * desk itself, a 404 page is judged UNVERIFIABLE without a model call, the
 * judge settles it, an unsupported claim never pays, and the desk's own
 * accounting proves no attempt paid anything.
 */
async function adversarialChecks(tester1, tester2, address, reward) {
  note("adversarial guards, live against the deployed desk");

  // The ask side: no reward, a deadline under the minimum, a rule over the limit.
  await refusedWrite(tester1, address, "ask_question", [QUESTION, RULE, Math.floor(Date.now() / 1000) + 86_400], 0n, "a question with no reward");
  await refusedWrite(tester1, address, "ask_question", [QUESTION, RULE, Math.floor(Date.now() / 1000) + 600], reward, "a deadline under one hour");
  await refusedWrite(tester1, address, "ask_question", [QUESTION, "r".repeat(701), Math.floor(Date.now() / 1000) + 86_400], reward, "a rule over the limit");

  // A question of its own, so the answer guards have something to hit.
  const guarded = await openQuestion(
    tester1,
    address,
    reward,
    QUESTION,
    RULE,
    86_400,
    "a question for the guards",
  );
  const guards = guarded.questionId;

  await refusedWrite(tester1, address, "answer_question", [guards, CLAIM, SOURCE_URL], 0n, "the asker answering their own question");
  await refusedWrite(tester2, address, "answer_question", [guards, CLAIM, "ftp://example.com/pricing"], 0n, "a source that is not http(s)");
  await refusedWrite(tester2, address, "answer_question", [guards, CLAIM, "https://localhost/pricing"], 0n, "a source on localhost");
  await refusedWrite(tester2, address, "answer_question", ["q-999", CLAIM, SOURCE_URL], 0n, "an answer for an unknown question");
  await refusedWrite(tester1, address, "review_answer", [guards, 0], 0n, "a review of an answer that does not exist");
  await refusedWrite(tester1, address, "close_question", [guards], 0n, "closing before the deadline");
  await refusedWrite(tester2, address, "withdraw", [], 0n, "a withdraw with no credit");

  // A real answer, citing a page that answers 404: the desk must not pay for it.
  const missingUrl = `https://example.com/clarion-missing-${Date.now().toString(36)}`;
  await write(tester2, address, "answer_question", [guards, CLAIM, missingUrl], 0n, "answer with a page that answers 404");
  const submitted = await waitForCondition("the answer", 10, async () => {
    const record = await readAnswer(tester1, address, guards, 0);
    return record === null ? null : record;
  });
  if (submitted.status !== "SUBMITTED") {
    throw new Error(`The guard answer is ${submitted.status}, expected SUBMITTED`);
  }

  await refusedWrite(tester2, address, "answer_question", [guards, CLAIM, SOURCE_URL], 0n, "a second answer from the same wallet");
  await refusedWrite(tester1, address, "cancel_question", [guards], 0n, "cancelling after somebody answered");
  await refusedWrite(tester2, address, "judge_answer", [guards, 0, true, "not the judge"], 0n, "a non-judge settling an answer");

  await write(tester1, address, "review_answer", [guards, 0], 0n, "review a page that answers 404");
  const unverifiable = await waitForCondition("the verdict", 12, async () => {
    const record = await readAnswer(tester1, address, guards, 0);
    return record !== null && record.status !== "SUBMITTED" ? record : null;
  });
  note(`404 page: ${unverifiable.status} — ${unverifiable.reason}`);
  if (unverifiable.status !== "UNVERIFIABLE") {
    throw new Error(`A 404 page came back ${unverifiable.status}, expected UNVERIFIABLE`);
  }

  await refusedWrite(tester2, address, "judge_answer", [guards, 0, true, "not the judge"], 0n, "a non-judge settling an UNVERIFIABLE answer");
  await write(tester1, address, "judge_answer", [guards, 0, false, "the cited page answered 404"], 0n, "the judge rejecting an UNVERIFIABLE answer");
  const settled = await readAnswer(tester1, address, guards, 0);
  if (settled.status !== "REJECTED") {
    throw new Error(`The judge left the answer ${settled.status}, expected REJECTED`);
  }
  note(`judge settled it: ${settled.status} — ${settled.reason}`);

  // An unsupported claim against a real page: it must not pay, whatever the
  // model calls it.
  const unsupported = await openQuestion(
    tester1,
    address,
    reward,
    "How much does the Cloudline Team plan cost per seat?",
    "The page must state the monthly price of the Team plan in US dollars.",
    86_400,
    "a claim the page cannot support",
  );
  await write(
    tester2,
    address,
    "answer_question",
    [unsupported.questionId, "The Team plan costs 9 USD per seat per month.", SOURCE_URL],
    0n,
    "answer with an unsupported claim",
  );
  await write(tester1, address, "review_answer", [unsupported.questionId, 0], 0n, "review an unsupported claim");
  const judgedClaim = await waitForCondition("the verdict on the unsupported claim", 12, async () => {
    const record = await readAnswer(tester1, address, unsupported.questionId, 0);
    return record !== null && record.status !== "SUBMITTED" ? record : null;
  });
  note(`unsupported claim: ${judgedClaim.status} — ${judgedClaim.reason}`);
  if (judgedClaim.status === "VERIFIED") {
    throw new Error("The desk paid for a claim that example.com does not state");
  }

  const outcome = await readJson(
    tester1.client,
    address,
    "get_question_json",
    [unsupported.questionId],
    "question json",
  );
  if (outcome.status !== "OPEN") {
    throw new Error(`The unsupported claim closed the question as ${outcome.status}`);
  }

  // The accounting: only the one happy-path award ever paid.
  const stats = await readJson(tester1.client, address, "get_stats", [], "stats");
  note(`accounting after the guards: ${JSON.stringify(stats)}`);
  if (stats.awarded !== 1) {
    throw new Error(`${stats.awarded} questions were awarded, expected exactly 1`);
  }
  if (stats.total_paid !== String(reward)) {
    throw new Error(`total_paid is ${stats.total_paid}, expected exactly ${reward}`);
  }
}

/**
 * The deadline path, and the only check that has to wait: `close_question`
 * refuses until the deadline has passed, and a question's deadline is at least
 * one hour ahead when it is asked. Off by default for that reason.
 *
 * Two questions are opened at the same time, so one wait covers both halves:
 *
 *   - one nobody answers, which must expire and refund its asker;
 *   - one answered before its deadline, where a close during the seven-day
 *     review grace must be refused and the answer must still be judgeable and
 *     paid after the deadline.
 */
async function refundCheck(tester1, tester2, address, reward, config) {
  note("deadline path: two questions with the one hour minimum deadline");

  const refunded = await openQuestion(
    tester1,
    address,
    reward,
    "What does the example.com page say about illustrative examples?",
    RULE,
    3_600 + 30,
    "ask (refund path)",
  );

  const answered = await openQuestion(
    tester1,
    address,
    reward,
    QUESTION,
    RULE,
    3_600 + 30,
    "ask (review grace path)",
  );

  await write(
    tester2,
    address,
    "answer_question",
    [answered.questionId, CLAIM, SOURCE_URL],
    null,
    "answer (review grace path)",
  );
  note(`${answered.questionId} was answered before its deadline`);

  const deadline = Math.max(refunded.deadline, answered.deadline);
  const waitMs = Math.max(0, (deadline - Math.floor(Date.now() / 1000)) * 1000) + 90_000;
  const minutes = Math.ceil(waitMs / 60_000);
  note(`waiting ${minutes} minutes for both deadlines to pass`);
  await new Promise((resolve) => setTimeout(resolve, waitMs));

  // The review grace: the answer is past the deadline, but it still has its
  // whole window to be judged, so the reward may not go back yet.
  await refusedWrite(
    tester1,
    address,
    "close_question",
    [answered.questionId],
    null,
    "closing over a timely answer inside its review grace",
  );

  const held = await readJson(
    tester1.client,
    address,
    "get_question_json",
    [answered.questionId],
    "question json",
  );
  if (held.status !== "OPEN") {
    throw new Error(`${answered.questionId} is ${held.status} after a refused close`);
  }
  const heldAnswer = await readAnswer(tester1, address, answered.questionId, 0);
  if (heldAnswer.status !== "SUBMITTED") {
    throw new Error(`The grace answer is ${heldAnswer.status}, expected SUBMITTED`);
  }
  note(`the grace held: ${answered.questionId} is still OPEN, the answer still SUBMITTED`);

  // ... and the answer is still judgeable after the deadline, and it pays.
  const verdict = await reviewAnswer(tester1, address, answered.questionId);
  if (verdict.status !== "VERIFIED") {
    throw new Error(
      `A timely answer reviewed after the deadline returned ${verdict.status} ` +
        `(${verdict.reason}); the review grace is not being honoured`,
    );
  }
  const paid = await waitForCondition("the grace winner's credit", 10, async () => {
    const value = await readRaw(tester2.client, address, "get_credit_of", [tester2.address]);
    const amount = BigInt(String(value));
    return amount >= reward ? amount : null;
  });
  note(`the grace paid: ${verdict.status}, ${paid} wei credited to the answerer`);

  await write(tester1, address, "close_question", [refunded.questionId], null, "close");

  const question = await readJson(
    tester1.client,
    address,
    "get_question_json",
    [refunded.questionId],
    "question json",
  );
  if (question.status !== "EXPIRED") {
    throw new Error(`${refunded.questionId} is ${question.status}, expected EXPIRED`);
  }

  const credit = await waitForCondition("the asker's refund", 10, async () => {
    const value = await readRaw(tester1.client, address, "get_credit_of", [tester1.address]);
    return BigInt(String(value)) >= reward ? BigInt(String(value)) : null;
  });
  note(`refund credit: ${credit} wei`);
  if (credit !== reward) {
    throw new Error(`The asker holds ${credit} wei, expected exactly ${reward}`);
  }

  if (config.hardening) {
    await write(tester1, address, "withdraw", [], null, "withdraw (refund)");
    const cleared = await waitForCondition("the cleared refund credit", 10, async () => {
      const value = await readRaw(tester1.client, address, "get_credit_of", [tester1.address]);
      return BigInt(String(value)) === 0n ? "cleared" : null;
    });
    note(`refund withdraw: ${cleared}`);
  }
}

async function main() {
  const config = readConfig();
  const tester1 = await loadWallet("tester1");
  const tester2 = await loadWallet("tester2");

  if (tester1.address.toLowerCase() === tester2.address.toLowerCase()) {
    throw new Error("Both keystores decrypt to the same wallet");
  }

  await reportBalance(tester1, config.reward);
  await reportBalance(tester2, 0n);

  const deployed = await deployDesk(tester1);
  const asked = await askAndAnswer(tester1, tester2, deployed.address, config.reward);
  const verdict = await reviewAnswer(tester1, deployed.address, asked.questionId);

  if (verdict.status !== "VERIFIED") {
    throw new Error(
      `The live review returned ${verdict.status} (${verdict.reason}). The desk did not pay ` +
        "for a fact that the page plainly states, so this run failed on purpose. No address " +
        "was recorded.",
    );
  }

  await payAndWithdraw(tester1, tester2, deployed.address, asked.questionId, config.reward);

  if (config.hardening) {
    await hardeningChecks(
      tester1,
      tester2,
      deployed.address,
      asked.questionId,
      config.reward,
    );
  }

  // Fast, and always run: the refund invariant without waiting for a deadline.
  await cancelAndRefund(tester1, deployed.address, config.reward);

  // The guards assert that exactly one award ever paid, so they run before the
  // deadline path, which awards a second question on purpose.
  if (config.guards) {
    await adversarialChecks(tester1, tester2, deployed.address, config.reward);
  }

  if (config.refundCheck) {
    await refundCheck(tester1, tester2, deployed.address, config.reward, config);
  }

  const stats = await readJson(tester1.client, deployed.address, "get_stats", [], "stats");
  note(`desk stats: ${JSON.stringify(stats)}`);

  await mkdir(path.join(ROOT, "artifacts"), { recursive: true });
  const artifact = {
    address: deployed.address,
    deployTx: deployed.hash,
    questionId: asked.questionId,
    stats,
    recordedAt: new Date().toISOString(),
  };
  await writeFile(
    path.join(ROOT, "artifacts", "studionet.json"),
    `${JSON.stringify(artifact, null, 2)}\n`,
    "utf8",
  );

  console.log(`\n[clarion] CONTRACT_ADDRESS=${deployed.address}`);
  console.log("[clarion] the desk lifecycle ran end to end on Studionet");
}

main().catch((error) => {
  console.error(`\n[clarion] failed: ${error.message}`);
  process.exitCode = 1;
});
