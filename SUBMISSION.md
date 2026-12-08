# Clarion — submission

## One line

Clarion is a fact desk on GenLayer: an asker locks a reward behind a question and the exact
rule that makes an answer valid, anyone answers with one public URL, and the contract reads
that page itself to pay the first answer it proves.

## What it is

- **Product**: a paid fact desk for analysts, journalists, researchers and small teams who
  need one specific public fact pinned down — what a vendor's pricing page says today, which
  release a changelog lists — and for anyone willing to be paid for finding and proving it.
- **Problem**: paying someone for an answer today means trusting the person, or trusting a
  platform. Clarion pays only when a cited public source really supports the answer, and pays
  nobody when it does not.
- **Not**: a dispute court, a conditional vault, or a betting market.

## The design point

The non-deterministic unit is **one answer**, not one case. Each answer is judged on its own
against the asker's rule, and the deterministic code decides who gets paid. Ordering is the
contract's job, never the model's: the first review that returns `VERIFIED` sets `AWARDED`, and
that closes every other path in the same transaction.

## How a reward moves

- `ask_question` — payable, reward > 0, question ≤ 280 chars, rule ≤ 700 chars, deadline
  1 hour to 30 days out. Returns `q-1`, `q-2`, …
- `answer_question` — anyone but the asker, one answer per wallet, claim ≤ 500 chars, one
  `http(s)` URL ≤ 500 chars, before the deadline.
- `review_answer` — permissionless. A duplicate-source pre-check runs deterministically first
  (no web, no model). Otherwise a single non-deterministic block fetches the page, strips and
  truncates it, fences it as untrusted data, and asks a model for strict JSON
  `{verdict, confidence, reason}`. Validators agree on the **verdict** alone.
  `VERIFIED` awards; `REJECTED`/`UNVERIFIABLE` only record.
- `judge_answer` — the deployer only, only on an `UNVERIFIABLE` answer on an open question.
- `close_question` — permissionless from the deadline plus the seven-day review grace, with
  nothing left to judge: `EXPIRED`, refunded to the asker. A `SUBMITTED` answer inside its
  review window, or an `UNVERIFIABLE` one the judge may still settle, holds the refund.
- `cancel_question` — the asker only, before the deadline, with no answers at all.
- `withdraw` — pull payments; the credit is zeroed before the transfer is emitted.

## Security properties

At most one award per question; a reward paid once or refunded once, never both and never
stranded; a refund waits for the seven-day review grace, so a timely answer keeps its whole
chance to be judged and the wait is still bounded; the asker cannot answer or race their own
question; a rejected, duplicate or late answer never pays; a verified answer can never be
overturned by the judge; the page is data and never instructions; value leaves only through
`withdraw`; every `TreeMap` read is membership-checked; there is no `__receive__`.

## Tests

103 pytest tests in direct mode with `genlayer-test==0.29.2` and `GENVM_VERSION=v0.2.16`, all
green: smoke, question limits, answer rules, review verdicts, duplicates without a model call,
payouts, closing and cancelling (including the review grace: a timely answer reviewed after the
deadline, a close refused during the grace, and the refund once the window has closed), the
judge, adversarial input (fenced or broken JSON, verdict aliases, a page carrying its own
verdict), a full lifecycle integration, and a structural lint that reads the contract source for
the pinned runner hash, flat storage, `gl.nondet` placement, a pure `leader_fn`,
membership-checked reads, and a single transfer site.

One honest limit: the direct runner has no chain layer, so an EVM payout cannot complete in a
unit test. The suite proves the accounting in front of the transfer; the live Studionet run
proves the payout itself.

## Live on Studionet

Explorer: https://explorer-studio.genlayer.com/address/0xb1A7012039b3BC8697F734538E588A5f4Fd81b59

Network: Studionet, chain 61999, currency GEN. The `Studionet` workflow deploys with two real
test wallets, verifies that code really exists at the reported address, asks a question about a
real public page, answers it, runs the real web-plus-model review against real validators,
reads the winner's credit back, withdraws it, and only then records the address here and in
`src/lib/genlayer.ts`.

## Repository

| Path | What it is |
|:--|:--|
| `contracts/clarion.py` | The contract: 922 lines, one non-deterministic block |
| `tests/` | 12 files, 103 tests, direct mode |
| `src/` | Vite + React + TypeScript desk, six pages, hash routing, no mock data |
| `scripts/studionet.mjs` | Live deploy and full lifecycle with two wallets |
| `scripts/record-address.mjs` | Records the deployed address in the three places that carry it |
| `README.md`, `docs/ARCHITECTURE.md`, `DEPLOY.md` | Product, design and operations |

## Identity

**Clarion** — a clear public call, and the desk that answers it. Chalk paper, charcoal ink,
vermilion accent, muted olive; wide-tracked uppercase labels, a serif display stack, monospace
for ids, addresses, rewards and countdowns, hairline rules and numbered sections. A printed
bulletin, not a crypto dashboard. The mark is a hand-drawn struck bell, inline SVG. System font
stacks only, no external font requests, no emoji, no neon.
