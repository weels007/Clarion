# Deploying Clarion

Two ways exist: the `Studionet` workflow (automated, two wallets, records the address), or
this by hand. Either way the contract source is `contracts/clarion.py`, and the constructor
takes **one argument**: the judge address.

## The two test wallets

Studionet is a development network with a built-in faucet. Create two wallets and export each
as a keystore:

```bash
# anywhere outside this repository
genlayer account create --name tester1      # or any wallet, then export it
genlayer account export --name tester1 --out tester1-keystore.json
genlayer account export --name tester2 --out tester2-keystore.json
```

Put them where the scripts look, and **never commit them** (`.gitignore` already excludes
`wallet/`, `*.keystore.json` and `*.password`):

```
wallet/tester1-keystore.json
wallet/tester1.password
wallet/tester2-keystore.json
wallet/tester2.password
```

`WALLET_DIR=/some/other/folder` overrides the location. In GitHub Actions the same two
wallets arrive as repository secrets instead:

| Secret | Value |
|:--|:--|
| `CLARION_TESTER1_KEYSTORE` | The whole keystore JSON of wallet A |
| `CLARION_TESTER1_PASSWORD` | Its password |
| `CLARION_TESTER2_KEYSTORE` | The whole keystore JSON of wallet B |
| `CLARION_TESTER2_PASSWORD` | Its password |

Both wallets need a little GEN from the Studionet faucet: one reward each, plus fees.

## Deploy with the script

```bash
npm install
node scripts/studionet.mjs
```

Studionet runs the fee-aware consensus family: a deploy or a write sent without a fee budget
is rejected before it reaches the network. The script estimates a preset for every call and
funds a review far above the light writes, because a review runs a real web fetch and a real
model call on every validator; unused budget is refunded at finalization. This is why the desk
uses `genlayer-js` 2.2.0 rather than the earlier line, which sends no fees at all.

The script:

1. decrypts both keystores and builds two `genlayer-js` clients against Studionet;
2. deploys `contracts/clarion.py` with **wallet A as the judge**, and waits for the deploy to
   be finalized before it reads anything back;
3. collects every address the deploy transaction names, and keeps the one that **answers as
   the desk**: `get_judge()` must return wallet A, which only a live contract that ran its
   constructor can do. A broken deploy leaves a Ghost, which answers nothing and whose writes
   are silent no-ops, so a run that cannot find such an address stops here. It also reports
   what `getContractCode` says, when the node serves it;
4. reads `get_judge()` and checks it is wallet A;
5. asks a question about `https://example.com`, answers it from wallet B, and runs a real
   review (real fetch, real model, real validators);
6. reads wallet B's credit, withdraws it, and checks the credit is zero afterwards;
7. writes `artifacts/studionet.json`.

Then record the address:

```bash
node scripts/record-address.mjs
```

That rewrites the three places that carry it — `src/lib/genlayer.ts` (the hard-set
`CONTRACT_ADDRESS`), the README line, and the explorer link in `SUBMISSION.md` — and nothing
else.

Optional, behind flags because they are slow or noisy:

- `CLARION_GUARDS=1` — drives the adversarial and integration cases against the deployed
  desk: every input guard is refused, a 404 page is judged `UNVERIFIABLE` without a model
  call, the judge settles it as `REJECTED`, an unsupported claim never pays, and the desk's
  accounting afterwards proves only the one happy-path award paid.
- `CLARION_HARDENING=1` — a review of an awarded answer must be refused, and a second withdraw
  of a spent credit must be refused.
- `CLARION_REFUND_CHECK=1` — the deadline path, the only check that has to wait, about 65
  minutes. Two questions are opened at the one hour minimum deadline at the same time: one
  nobody answers, which must expire and refund its asker, and one answered before its deadline,
  where a close inside the seven-day review grace must be refused, the answer must still be
  reviewed after the deadline and pay, and the refund of the first question must then go
  through. The refund invariant itself is proved in every run, quickly, through
  `cancel_question`: the asker cancels a question nobody answered, gets the reward back as a
  credit, and withdraws it.

From the workflow, the same three checks are `[guards]`, `[hardening]` and `[refund]` in the
subject line of a `[studionet]` commit message, or the `guards`, `hardening_checks` and
`refund_check` inputs on a manual dispatch.

The deadline path asks both questions with the **one hour minimum deadline**, waits for the
deadlines to pass, proves the review grace holds, reviews the timely answer, then closes the
unanswered question and checks the reward came back to the asker. It runs after the guards,
which assert that exactly one award paid.

## Deploy by hand (CLI)

```bash
genlayer network set studionet
genlayer deploy --contract contracts/clarion.py --args '["0xYourJudgeAddress"]'
```

Then check three things before trusting the address:

```bash
# 1. The schema really is the desk
genlayer schema --contract <address>
#    expect: get_judge, get_question_count, get_question_json, get_answer_json,
#            get_credit_of, get_stats, get_answer_lookup, get_answered_count,
#            ask_question (payable), answer_question, review_answer, judge_answer,
#            close_question, cancel_question, withdraw

# 2. The judge is the address you meant
genlayer call --contract <address> --method get_judge

# 3. The desk is empty
genlayer call --contract <address> --method get_stats
```

If the schema lists a method named `__receive__`, or the deploy reports an address where
`getContractCode` returns nothing, stop: that is a Ghost, not a desk.

## A smoke question, by hand

```bash
# Ask, locking 1 GEN behind a deadline one hour out
genlayer write --contract <address> --method ask_question \
  --args '["What does the example.com page say this domain is for?",
           "The page must state that this domain is for use in illustrative examples in documents.",
           <unix-timestamp-one-hour-ahead>]' \
  --value 1000000000000000000

# Any other wallet answers with the page that proves it
genlayer write --contract <address> --method answer_question \
  --args '["q-1", "The domain is for use in illustrative examples in documents.", "https://example.com"]'

# Anyone reviews it: this fetches the page and runs the model
genlayer write --contract <address> --method review_answer --args '["q-1", 0]'

# Read the verdict, the question state and the winner's credit
genlayer call --contract <address> --method get_answer_json --args '["q-1", 0]'
genlayer call --contract <address> --method get_question_json --args '["q-1"]'
genlayer call --contract <address> --method get_credit_of --args '["0xWinnerAddress"]'
```

A review of a real page takes a while: the transaction runs a web request and a model call
inside validators, so give it a minute or two before assuming it failed.

## What you must never do

- Never commit a keystore or a password. If a key is ever needed for the frontend, it goes in
  through the app's key tool, not into a file.
- Never read the contract address from the environment: it is hard-set in
  `src/lib/genlayer.ts` so the built app and the repository cannot disagree.
- Never deploy a second, different contract source and record its address: one contract source
  in this repository, only the deployed address changes per run.
