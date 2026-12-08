/** Raw errors, translated into something a person can act on. */

const KNOWN: Array<{ test: RegExp; explain: string }> = [
  {
    test: /nothing to withdraw/i,
    explain: "This wallet has nothing to withdraw.",
  },
  {
    test: /the asker cannot answer their own question/i,
    explain: "You cannot answer a question you asked.",
  },
  {
    test: /already answered this question/i,
    explain: "This wallet has already answered that question.",
  },
  {
    test: /question is not open/i,
    explain: "That question is closed and accepts nothing more.",
  },
  {
    test: /deadline has passed|deadline has already passed|deadline has not passed/i,
    explain: "The deadline rules do not allow that action right now.",
  },
  {
    test: /a question needs a reward/i,
    explain: "A question needs a reward attached.",
  },
  {
    test: /only the judge/i,
    explain: "Only the judge of this desk can settle an answer.",
  },
  {
    test: /only the asker/i,
    explain: "Only the asker can do that.",
  },
  {
    test: /only an unverifiable answer|answer has already been judged/i,
    explain: "That answer cannot be settled again.",
  },
  {
    test: /the review window has closed/i,
    explain: "The review window for that question has closed.",
  },
  {
    test: /an answer is still inside its review window/i,
    explain:
      "An answer filed before the deadline still has its review window. The reward stays locked until that window closes.",
  },
  {
    test: /an answer is still waiting for the judge/i,
    explain:
      "An answer is waiting for the judge of this desk. The reward stays locked until the judge settles it or the review window closes.",
  },
  {
    test: /duplicate source/i,
    explain: "That source already proved another answer.",
  },
  {
    test: /\b429\b|rate limit|too many requests/i,
    explain:
      "Studionet is rate limiting this browser's reads. The desk backs off and retries; if it keeps happening, leave one tab open and give it a moment.",
  },
  {
    test: /budget|out of gas|gas limit/i,
    explain: "The wallet cannot cover the fee for this transaction.",
  },
  {
    test: /insufficient funds|insufficient balance/i,
    explain: "This wallet does not hold enough GEN, including the fee.",
  },
  {
    test: /user rejected|user denied|denied transaction|rejected the request|4001/i,
    explain: "The wallet refused the transaction.",
  },
  {
    test: /undefined hex value of 20 bytes/i,
    explain: "The desk lost its signing account. Connect the wallet again.",
  },
  {
    test: /wrong network|chain mismatch|does not match the client/i,
    explain: "The wallet is on another network. Switch it to Studionet and try again.",
  },
  {
    test: /timeout|timed out|no response/i,
    explain:
      "Studionet did not answer in time. The transaction may still settle — check Activity.",
  },
  {
    test: /failed to fetch|networkerror|fetch failed|load failed/i,
    explain: "The Studionet endpoint could not be reached from this browser.",
  },
  {
    test: /no wallet|not installed|provider is not available/i,
    explain: "No browser wallet is available in this browser.",
  },
  {
    test: /fee|budget/i,
    explain:
      "The network rejected the fee budget for this call. Try it again; the desk always funds a fresh preset.",
  },
  {
    test: /already being sent/i,
    explain: "That action is already on its way. Wait for it to settle.",
  },
];

export function explainError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : (() => {
            try {
              return JSON.stringify(error);
            } catch {
              return String(error);
            }
          })();

  for (const entry of KNOWN) {
    if (entry.test.test(raw)) {
      return entry.explain;
    }
  }

  const trimmed = raw.trim();
  if (trimmed === "") {
    return "The desk could not complete that request.";
  }
  return trimmed.length > 220 ? `${trimmed.slice(0, 219)}…` : trimmed;
}
