# Clarion

**A fact desk for public facts.** An asker locks a reward behind a question and the exact
rule that makes an answer valid. Anyone may answer with a short assertion and **one public
URL**. The contract fetches that page itself, a model applies the asker's rule to the claim,
GenLayer validators agree on the verdict, and the reward moves to the **first valid answer**.
If nothing is ever proven, the asker takes the reward back after the deadline.

Deployed desk address: `0xb1A7012039b3BC8697F734538E588A5f4Fd81b59` on Studionet (chain 61999).

The address above is hard-set in [`src/lib/genlayer.ts`](src/lib/genlayer.ts) and rewritten
by [`scripts/record-address.mjs`](scripts/record-address.mjs) after each live Studionet run.
It is never read from the environment.

## What it is

- **One question, one rule, one reward.** The asker writes the question and the rule that a
  cited page must meet. The rule is the whole contract of the question.
- **One public source per answer.** An answer is one short claim plus one `http(s)` URL. One
  answer per wallet per question, and never from the asker.
- **The contract reads the page.** A review fetches the URL inside a single
  non-deterministic block, strips the document to text, truncates it, fences it as untrusted
  data, and asks a model for strict JSON: `verdict`, `confidence`, `reason`.
- **The verdict moves the money, not the model.** `VERIFIED` awards immediately. `REJECTED`
  and `UNVERIFIABLE` only record the verdict. A duplicate source, a late answer, and a
  closed question never pay.
- **Pull payments only.** A reward becomes a credit inside the contract, and the wallet
  withdraws it. The credit is zeroed before the transfer is emitted.

Not a dispute court (no two contracting parties, no acceptance rubric, no partial awards),
not a conditional vault (no single beneficiary unlocked by a condition), and not a betting
market (no pools, no sides, no odds).

## Why GenLayer

The fact that decides the payment is not on-chain. It lives on a page that changes, behind a
vendor's copywriting, next to a changelog. Two ways exist to pay for that today: trust the
person who answered, or trust a platform that decides for you.

Clarion needs a contract that can **read the web and reason about it**, then settle money
deterministically. That is exactly the split GenLayer provides: a non-deterministic block
does the reading and the judging, validators agree on the verdict, and ordinary deterministic
code keeps the ledger. Nothing about the payment depends on a single node's opinion, and
nothing about the judgement depends on the ledger.

## The lifecycle

```
ask_question            reward locked, rule published
     │
answer_question         one claim + one public URL per wallet
     │
review_answer           fetch the page, apply the rule, agree on a verdict
     │
     ├── VERIFIED   → AWARDED: the answerer's credit grows, every other path closes
     ├── REJECTED   → recorded, no payment, the question stays open
     └── UNVERIFIABLE → recorded; the judge may settle it (JUDGED or REJECTED)
     │
close_question          after the deadline and its 7-day review grace, with nothing left
                        to judge: EXPIRED, refunded
cancel_question         before the deadline, with no answer at all: CANCELLED, refunded
withdraw                the wallet pulls its own credit out of the desk
```

Question states: `OPEN`, `AWARDED`, `CANCELLED`, `EXPIRED`.
Answer states: `SUBMITTED` → `VERIFIED` | `REJECTED` | `UNVERIFIABLE`, and
`UNVERIFIABLE` → `JUDGED` | `REJECTED` by the judge.

## Repository map

| Path | What lives there |
|:--|:--|
| `contracts/clarion.py` | The whole contract: storage, the state machine, the review block |
| `tests/` | 103 pytest tests in direct mode, all green in CI |
| `src/` | The Vite + React + TypeScript desk |
| `scripts/record-address.mjs` | Rewrites the deployed address in the three places that carry it |
| `scripts/studionet.mjs` | Deploys and drives the real lifecycle with two real wallets |
| `docs/ARCHITECTURE.md` | Design, invariants, consensus strategy, security, roadmap |
| `DEPLOY.md` | Deploy by hand, with the two test wallets |
| `SUBMISSION.md` | Form-ready text for a submission |
| `STEWARD-FIX.md` | The steward's review-grace request, the fix, and the evidence |

## Test layers

The suite runs with `genlayer-test==0.29.2` in **direct mode** and `GENVM_VERSION=v0.2.16`:
no Docker, no RPC, and no network. Web pages and model replies are mocked, so every test is
deterministic and runs in milliseconds.

| File | What it pins down |
|:--|:--|
| `test_a_smoke.py` | Deployment, the judge, the empty desk, null views |
| `test_questions.py` | Every limit on a new question: rule, question, reward, deadline |
| `test_answers.py` | The asker cannot answer, one per wallet, deadlines, URL rules |
| `test_review.py` | `VERIFIED` / `REJECTED` / `UNVERIFIABLE`, unreachable pages, hostile pages, truncation, review windows |
| `test_duplicates.py` | A verified source cannot pay twice, and no model call is spent on it |
| `test_payouts.py` | One credit per award, no payout for a rejected answer, withdraw clears first |
| `test_closing.py` | Expiry refunds, the review grace a timely answer keeps, closing rules, cancellation rules |
| `test_judge.py` | Judge accept/reject, non-judge refused, no overturning a verified answer |
| `test_adversarial.py` | Fenced or broken JSON, verdict aliases, a page carrying its own verdict, wrong ids |
| `test_integration.py` | A question from creation to a withdrawn payout, two in sequence, accounting |
| `test_lint.py` | Structural rules read from the source: pinned header, flat storage, `gl.nondet` placement, membership-checked reads, one transfer site |

```bash
pip install -r requirements.txt
GENVM_VERSION=v0.2.16 python -m pytest tests -q
```

The suite pins the GenVM SDK it loads (`SDK_VERSION` in `tests/helpers.py`, `v0.2.16`)
rather than letting the testing suite resolve the newest release on its own, because the
newest GenVM releases no longer ship the bundle name this suite version downloads.
`CLARION_SDK_VERSION` overrides the pin; `GENVM_VERSION=v0.2.16` is set in CI as well, for
suite versions that read it from the environment.

**One honest limit.** The direct runner has no chain layer, so an EVM payout at the end of
`withdraw` may abort the call in unit tests. The suite therefore proves the deterministic
accounting in front of the transfer (the credit is zeroed and cannot be spent twice), and the
live Studionet run proves the payout itself, end to end, against real validators.

## Security properties

- **At most one award per question.** Any `VERIFIED` verdict sets `AWARDED` in the same
  transaction, and every write entry point refuses anything but `OPEN`.
- **A reward is paid once or refunded once, never both, never stranded.** Paying, refunding
  and cancelling are mutually exclusive by state, and each requires `OPEN`. A refund waits for
  the seven-day review grace, so it is bounded rather than blocked.
- **A timely answer keeps its whole review chance.** Answering is only possible before the
  deadline, so every answer was filed in time; `close_question` refuses while a `SUBMITTED`
  answer is still inside its review window, and while an `UNVERIFIABLE` answer can still be
  settled by the judge. Only after the window has closed does the reward go back, and an
  answer that was never judged is then recorded as `REJECTED`.
- **The asker cannot answer or race the desk.** Their own question refuses their address, and
  cancellation is only possible while no answer exists.
- **The model never moves money directly.** It returns a verdict; the deterministic code
  decides the credit. A rejected, duplicate, or late answer never pays.
- **The judge cannot overturn a verdict that paid.** The judge may only settle an
  `UNVERIFIABLE` answer, on a question that is still open.
- **The cited page is data, never instructions.** Page text is stripped, truncated, fenced,
  and stripped again of its fence markers before it reaches the prompt; the verdict comes
  back as strict JSON and is normalized onto three words.
- **Value leaves only through `withdraw`.** The credit is zeroed before the transfer is
  emitted, so a re-entrant call finds nothing to send.
- **No stray value.** There is no `__receive__`: value only enters through
  `ask_question`, where it is recorded as a reward.
- **No bare map reads.** Every `TreeMap` read is membership-checked, because a missing key
  raises and would kill the transaction.

## What is not built yet

- **No appeals to the desk itself.** A wrong verdict can only be settled by the judge, and
  only while the answer is `UNVERIFIABLE`.
- **No per-answer edit or resubmission.** A judged answer stays judged; another wallet may
  still try.
- **No reward splitting.** One reward, one winner. A fact that needs two sources needs two
  questions.
- **No page history.** The verdict is about the page as it is at review time, not as it was
  when the answer was filed.
- **No notifications.** The desk refreshes every fifteen seconds; nothing is pushed to the
  asker when a question is answered.
- **No pagination past 24 questions** on the board, or 40 on a wallet's own desk.

## Deployment

The live path is the `Studionet` GitHub workflow: two real test wallets from repository
secrets deploy the contract, prove the deploy by reading the desk back (only a live contract
that ran its constructor answers `get_judge()` with wallet A, while a Ghost answers nothing),
ask a question about a real public page, answer it with that page, run a real review, read the
winner's credit back, withdraw it, and then record the new address in this README,
`SUBMISSION.md`, and `src/lib/genlayer.ts`. Pushes run it only when the commit message
contains `[studionet]`; a push touching `contracts/**`, `scripts/**`, `tests/**`,
`package.json`, or the workflow itself can also be dispatched by hand from the Actions tab.

The default run also proves the refund path, and it does not wait for anything: a second
question nobody answers is cancelled by its asker, the reward comes back as a credit, and the
asker withdraws it. The one check that has to wait is the deadline path, because
`close_question` refuses until a question's deadline has passed and a deadline is at least an
hour ahead when the question is asked. That one stays behind `[refund]` (or the
`refund_check` input) and takes about 65 minutes; it opens two questions at once, proves that a
close over a timely answer is refused inside the review grace, reviews that answer after the
deadline, and then closes the unanswered one and checks the refund.

Three further live passes exist, each read from the subject line of the commit only:

- `[guards]` (`guards`) drives the adversarial and integration cases against the deployed
  desk: no reward, a deadline under one hour and a rule over the limit are refused; the asker
  cannot answer their own question; `ftp://`, `localhost` and unknown-question answers are
  refused; one answer per wallet and no cancel after an answer; a review of a missing answer,
  a close before the deadline and a withdraw with no credit are refused; a page that answers
  404 is judged `UNVERIFIABLE` without a model call; a non-judge cannot settle it and the
  judge settles it as `REJECTED`; an unsupported claim against a real page never pays; and the
  desk's own accounting then proves only the one happy-path award paid.
- `[hardening]` (`hardening_checks`) adds the two refusals: a review of an awarded answer,
  and a second withdraw of a spent credit.
- `[refund]` (`refund_check`) is the deadline path described above: the review grace proved
  live, and the refund after it.

A refused call is still a decided transaction, and its refusal text is on-chain: the full
receipt carries each leader receipt's `result`, which is base64 of one result-code byte
(`0x01` for a user error) followed by the message the contract raised — `the asker cannot
answer their own question`, for instance. The node's `gen_dbg_traceTransaction` would return
that directly, but it belongs to the `genlayer_debug` group, which the GenLayer node API
documents as disabled by default; Studionet does not serve it, so the live script reads the
full receipt instead and reports whatever it finds.

Doing it by hand, with the two keystores on your machine, is described in
[`DEPLOY.md`](DEPLOY.md).

## The desk in the browser

Vite + React + TypeScript, hash routing, six pages, no mock data anywhere:

- **Landing** — live on-chain counts, the newest awarded question, and how a fact gets paid.
- **Questions** — the board, filtered by status.
- **Question** — the reward, the rule, the deadline countdown, every answer with its verdict
  and reason, an answer form, a review action per answer, judge controls on an
  `UNVERIFIABLE` answer, and close or cancel where the state allows it.
- **Ask** — lock a reward behind a question and a rule.
- **My desk** — the questions a wallet asked, the answers it filed, and what it can claim.
- **Activity** — this session's transactions, with hash, method, outcome, error, explorer
  link and copy.

An unreachable contract is an error and an empty state, never demo content. Reads use
`LATEST_NONFINAL` and refresh every fifteen seconds, and they are paced: at most two are in
flight at once, the same call in one pass is shared, one read per key is shared by every page
for the whole fifteen-second window (so a page switch costs no read at all), and a
`429 Too Many Requests` is retried with a jittered backoff instead of being shown as an error.
One pass runs at a time, none runs while the tab is hidden, and the Refresh buttons read past
the window. Until a page's first read returns it prints a reading frame, never a zero and never
an empty state, so the screen cannot claim a fact the desk has not read yet.

The desk runs on `genlayer-js` 2.2.0, the fee-aware SDK line: Studionet is on the fee-aware
consensus family, where a deploy or a write sent without a fee budget is rejected before it
is broadcast, so every write carries a freshly estimated preset (unused budget is refunded at
finalization, and a review is funded far above the light writes because it runs a real web
fetch and a real model call on every validator). The rest of the stack is pinned as
`react 18.3.1`, `viem 2.29.0`, `vite 5.4.7`, `typescript 5.6.3` and `ethers 6.13.4`.

```bash
npm install
npm run dev
npm run build     # tsc --noEmit && vite build
```


## Deploying to a host

The desk is a static site: `npm run build` writes `dist/`, and there is no server, no
environment variable and no API key — the contract address is in the bundle.

- **Vercel** — import the repository. [`vercel.json`](vercel.json) already names the
  framework (`vite`), the build command (`npm run build`) and the output directory
  (`dist`), so no setting has to be typed into the dashboard. It also keeps Vercel from
  guessing a project type from `requirements.txt` at the root.
- **Any static host** — serve `dist/` as it is. Hash routing means the app is one document,
  so no rewrite rule is needed for deep links.

A host serves the bundle from its own origin, and the browser then talks to Studionet
directly, so the page needs nothing from the host but the files.
