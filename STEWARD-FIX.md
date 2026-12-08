# Steward request: the seven-day review grace

## The request

> Please preserve the stated seven-day review grace for timely pending answers. `close_question`
> must not expire and refund a question while a timely submitted answer still has that review
> opportunity. Add regression coverage for a timely answer reviewed after the answer deadline,
> close attempts during the grace period, and refund eligibility after the review window ends.

## What was wrong

The desk documents a seven-day review grace: `CLOSE_GRACE = 7 * 86400`, added to a question's
deadline. `review_answer` honours it —

```python
if _now() > _coerce_int(question.deadline, 0) + CLOSE_GRACE:
    raise gl.vm.UserError("the review window has closed")
```

— but `close_question` did not. It only refused a question that already held a `VERIFIED`
answer:

```python
if now <= _coerce_int(question.deadline, 0):
    raise gl.vm.UserError("the deadline has not passed yet")

for other_index in range(_coerce_int(question.answer_count, 0)):
    other_key = _answer_key(question_id, other_index)
    if other_key in self.answers and self.answers[other_key].status == ANSWER_VERIFIED:
        raise gl.vm.UserError("question already has a verified answer")
```

A `VERIFIED` answer cannot coexist with an `OPEN` question, because `_award` sets `AWARDED` in
the same transaction, so that guard could never fire on a question anybody could still close.
The consequence: the moment a deadline passed, anyone — the asker first among them — could
`close_question`, take the reward back, and the timely answer waiting to be judged lost its
review opportunity. The seven-day grace was advertised and unreachable in practice, and the
judge's path to settle an `UNVERIFIABLE` answer was lost with it.

## The fix

`contracts/clarion.py`, `close_question`:

```python
answer_count = _coerce_int(question.answer_count, 0)
review_open = now <= deadline + CLOSE_GRACE
for other_index in range(answer_count):
    other_key = _answer_key(question_id, other_index)
    if other_key not in self.answers:
        continue
    status = self.answers[other_key].status
    if status == ANSWER_VERIFIED:
        raise gl.vm.UserError("question already has a verified answer")
    if not review_open:
        continue
    if status == ANSWER_SUBMITTED:
        raise gl.vm.UserError("an answer is still inside its review window")
    if status == ANSWER_UNVERIFIABLE:
        raise gl.vm.UserError("an answer is still waiting for the judge")
```

and, once the window has passed, the answers that were never judged are recorded honestly:

```python
for other_index in range(answer_count):
    other_key = _answer_key(question_id, other_index)
    if other_key not in self.answers:
        continue
    if self.answers[other_key].status == ANSWER_SUBMITTED:
        self.answers[other_key].status = ANSWER_REJECTED
        self.answers[other_key].reason = "the review window has closed"
```

Why this shape:

- **Only timely answers exist.** `answer_question` refuses once `now > deadline`, so every answer
  on a question was filed inside the answer window. "A timely pending answer" is therefore every
  `SUBMITTED` answer, and it needs no extra field to identify it.
- **The wait is bounded, so nothing is stranded.** `CLOSE_GRACE` is a constant, not a state
  somebody can extend, so `deadline + CLOSE_GRACE` always arrives and the asker can always take
  the reward back. The refund is delayed by at most seven days, never blocked.
- **The judge keeps its window too.** An `UNVERIFIABLE` answer is settled by the judge "on a
  question that is still `OPEN`". A close during the grace would have destroyed that path as
  well, so `UNVERIFIABLE` answers hold the refund for the same bounded window.
- **The boundary matches the review.** `review_answer` accepts while `now <= deadline +
  CLOSE_GRACE` and refuses after; `close_question` refuses while `now <= deadline + CLOSE_GRACE`
  and accepts after. There is no second where one is allowed and the other is not.
- **No new storage, no new state, one `gl.public.write`.** The change reads the answers the
  question already counts and adds no field, so the storage layout, the lint rules and the
  schema are unchanged.

Nothing else in the lifecycle moved: `cancel_question` still needs no answers at all,
`review_answer` still refuses after the window, `judge_answer` still needs `UNVERIFIABLE` on an
`OPEN` question, and `_award` still closes every other answer in the same transaction.

## Regression coverage

`tests/test_closing.py` gained eight tests, one per claim in the request plus the boundaries:

| Test | What it pins down |
|:--|:--|
| `test_a_timely_answer_is_reviewed_after_the_deadline` | A review after the answer deadline, inside the grace, returns `VERIFIED` and pays exactly one reward; the asker gets nothing |
| `test_closing_is_refused_while_a_timely_answer_can_still_be_reviewed` | A close during the grace is refused for a stranger, the question stays `OPEN`, the answer stays `SUBMITTED`, the asker's credit stays `0`, and `expired` stays `0` |
| `test_the_asker_cannot_close_over_their_own_pending_answer` | The same refusal for the asker, the caller with the most to gain |
| `test_closing_is_refused_on_the_last_second_of_the_review_window` | At exactly `deadline + CLOSE_GRACE` the close is still refused **and** the review still succeeds, so the two boundaries are the same second |
| `test_closing_is_refused_while_the_judge_can_still_settle` | An `UNVERIFIABLE` answer holds the refund, and the judge can still settle it after the deadline |
| `test_closing_after_the_review_window_refunds_the_asker` | One second past the window the close succeeds: `EXPIRED`, the reward is the asker's credit, nothing was paid, and the answer that was never judged is recorded `REJECTED` with `the review window has closed` |
| `test_a_rejected_answer_does_not_hold_the_refund` | A judged-and-rejected answer does not block the refund, so the guard is not "any answer blocks closing" |
| `test_one_rejected_answer_does_not_release_another_pending_one` | On a question with two answers, the judged one does not release the other's grace: the close is refused, and the second answer still pays when it is reviewed after the deadline |

Two existing tests were adjusted, because they had been relying on the defect:

- `tests/test_review.py::test_review_on_a_closed_question_is_refused` now moves the clock past
  the deadline **and** the grace before closing. The assertion is unchanged: a review on a
  closed question is refused.
- `tests/test_judge.py::test_the_judge_cannot_act_after_expiry` does the same, and still asserts
  that the judge cannot act on an expired question.

The suite is 103 tests in direct mode (`genlayer-test==0.29.2`, `GENVM_VERSION=v0.2.16`).

## The desk in the browser

`src/pages/Question.tsx` mirrors the contract instead of offering an action that would be
refused: the close button is hidden while `inReviewWindow` and any answer is `SUBMITTED` or
`UNVERIFIABLE`, and a quiet notice explains that the reward stays locked until the answer has had
its window. `src/lib/errors.ts` translates both new refusals, so a wallet that sends the call
anyway reads why instead of a raw string.

## The live proof

`scripts/studionet.mjs` (`[refund]`, or the `refund_check` input) now proves this on Studionet
with two real wallets, inside the one wait it already had. It opens **two** questions at the one
hour minimum deadline:

1. one nobody answers, which must expire and refund its asker;
2. one answered by wallet B before its deadline.

After both deadlines pass it:

- calls `close_question` on the answered question and **requires the transaction to settle and
  fail** (`refusedWrite`, which only counts a failure carrying a real `tx 0x…`), reporting the
  desk's own words;
- reads the question back and requires it still `OPEN` with the answer still `SUBMITTED`;
- runs a real review of that answer **after the deadline** and requires `VERIFIED`, then reads
  wallet B's credit and requires the reward to be there;
- closes the unanswered question, requires `EXPIRED`, and requires the asker's credit to be
  exactly the reward.

The guards run before this path, because they assert that exactly one award ever paid.

## Evidence

**Contract.** `contracts/clarion.py`, `close_question` (the two loops above). Storage is
unchanged (four flat maps, no new field), and the contract still has exactly one
non-deterministic block, in `review_answer`; `test_lint.py` re-checks both.

**Direct-mode suite, 103 tests, green.** The `Contracts (pytest, direct mode)` job of the commit
that carries this fix reported `103 passed in 3.46s` (36 s including install and the cached GenVM
runner) — the eight new ones listed above, plus the two adjusted ones and the 93 that were
already there. Reproduce with `GENVM_VERSION=v0.2.16 python -m pytest tests -q`.

**Frontend build, green.** `App (typecheck and build)` in the same run: `tsc --noEmit && vite
build`, 29 s, no errors. `publish_preview` also built the desk from the changed sources.

**Live on Studionet, guards pass.** An earlier run of the same commit (`5c606f6`) deployed the
fixed contract and drove the adversarial pass against it — 6 m 36 s, green — including the
`close_question` refusal before the deadline (`the desk said: the deadline has not passed yet`)
and the accounting `{"questions":4,"awarded":1,"expired":0,"total_paid":"1000000000000000000"}`.

**Live on Studionet, the grace itself — the run that closes this request.** `[refund]` on
`e5d93ab`, job 147229706484, green in 70 m 4 s (62 of those minutes are the one hour minimum
deadline the question needs). Deploy transaction
`0x9e3e758bbc2d9223a2e4eab23dff1f67c514cbf7fb3d48ebad5fc7dcbe5b62ba`; the desk that answered
`get_judge()` and `getContractCode` is **`0xb1A7012039b3BC8697F734538E588A5f4Fd81b59`**, and it is
the address now recorded in `README.md`, `SUBMISSION.md` and `src/lib/genlayer.ts`.

The log, in order, with the transactions that carry it:

```
q-3 opened (no answer, 1 hour deadline), q-4 opened and answered before its deadline
waiting 62 minutes for both deadlines to pass

tester1 → close_question
close_question refused (closing over a timely answer inside its review grace):
  status=5 execution=FINISHED_WITH_ERROR
the desk said: an answer is still inside its review window
refused as expected — ... (tx 0x0fcd810ebe88ea0f7d36963bec400996d108339c41b12c8c0423385de0d1e707)
the grace held: q-4 is still OPEN, the answer still SUBMITTED

tester1 → review_answer   (tx 0x1d5bcf7beddfa1e9707583e786a414ae715a64036f03fa32aa16039a2b1c72f8)
verdict: VERIFIED — The page explicitly states the domain is for use in documentation examples,
  matching the required illustrative examples in documents.
the grace paid: VERIFIED, 1000000000000000000 wei credited to the answerer

tester1 → close_question  (q-3, tx 0x8f007e347361d88e8d4d2806f7e36f0f78e86b1ab8397d67d7f58fcb4741d20d)
refund credit: 1000000000000000000 wei

desk stats: {"questions":4,"awarded":2,"expired":1,"total_paid":"2000000000000000000"}
```

Three things this proves, each the exact claim in the request:

1. **A timely answer is reviewed after the answer deadline.** q-4 was answered before its
   deadline, its deadline passed, and the review still returned `VERIFIED` and credited exactly
   1 GEN to the answerer.
2. **A close during the grace is refused.** The `close_question` on q-4 settled and failed with
   the desk's own words (`an answer is still inside its review window`), the question stayed
   `OPEN`, and the answer stayed `SUBMITTED` — checked by reading both back.
3. **Refund eligibility after the window.** The separate question q-3, which nobody answered,
   closed normally (`EXPIRED`, refund 1 GEN to the asker), so the grace delays a refund without
   blocking one, and the accounting adds up: two awards paid (the happy path and the grace
   answer), one expiry refunded, `total_paid` exactly 2 GEN.

The refusal is a real transaction on chain carrying the desk's own words, and the review of the
same answer after the deadline is the one that pays — which is exactly the opportunity the old
`close_question` destroyed.


