# Clarion — architecture

## The design in one paragraph

Clarion separates two things that are usually mixed: **judging** and **paying**. Judging is
non-deterministic — somebody has to read a web page and decide whether it says what an answer
claims. Paying is deterministic — a reward either moves once or is refunded once. The contract
contains exactly one non-deterministic block, `review_answer`, and that block judges **one
answer**, never a case. Every decision about ordering, exclusivity and money is taken by
ordinary Python over flat storage.

## Why the unit is one answer

A case-level judgement ("is this question settled?") would put ordering inside the model: the
model would have to know what the other answers said, and the payment would depend on a
comparison the contract did not make. Clarion instead judges each answer against the asker's
rule and the one page it cites, and then the deterministic code decides who gets paid:

```
review_answer(q, i):
    refuse unless question OPEN and now <= deadline + 7 days
    refuse unless answer i is SUBMITTED
    if any other answer of q is VERIFIED with the same source_url:
        answer i := REJECTED, reason "duplicate source"   (no web, no model)
        return
    verdict := prompt_comparative(leader_fn)              (the only nondet work)
    if verdict == VERIFIED: award(q, i, VERIFIED)
    else: answer i := verdict, reason := ...
```

The first review that returns `VERIFIED` awards, and awarding sets the question to `AWARDED`,
which closes every other path: no second review, no close, no cancel, no judge. Ordering is
therefore decided by whichever transaction the network executes first, not by a model's
opinion of who was quicker.

## Storage

Fat-free and flat, because nested collections are how this SDK breaks:

| Field | Type | Purpose |
|:--|:--|:--|
| `judge` | `Address` | The only address that may settle an `UNVERIFIABLE` answer |
| `question_count` | `u256` | Question ids are `q-1`, `q-2`, … derived from this |
| `awarded_count`, `expired_count`, `total_paid` | `u256` | Desk statistics |
| `questions` | `TreeMap[str, Question]` | One dataclass per question, no nested maps |
| `answers` | `TreeMap[str, Answer]` | Key `f"{question_id}|{index}"` |
| `credits` | `TreeMap[str, u256]` | Withdrawable credit, keyed by `0x…` text |
| `counters` | `TreeMap[Address, u256]` | Answers filed per wallet |

`Question` and `Answer` hold only `str`, `bool`, `u256` and `Address`. There is no
`DynArray`, no nested `TreeMap`, and no collection inside a dataclass. Every numeric field is
a `u256`; counts are read through `int()` and written through `u256()`.

**Every read is membership-checked** (`self.questions[qid] if qid in self.questions else
None`), because a bare read of a missing key raises `KeyError` and kills the transaction. The
lint test enforces this: a method that touches a `TreeMap` must either guard the read or go
through `_question_or_fail` / `_answer_or_fail`.

## Consensus strategy per answer

`review_answer` runs one `leader_fn`:

1. `gl.nondet.web.get(source_url)` — the only network access in the contract.
2. Status, then body, then `_page_text`: strip `<script>`, `<style>`, comments and tags,
   decode the common entities, collapse whitespace, truncate to 8000 characters.
3. `_build_prompt` fences the page between `<<<CITED-PAGE` and `CITED-PAGE>>>`, defusing any
   copy of those markers inside the page, the question, the rule and the claim.
4. `gl.nondet.exec_prompt(prompt, response_format="json")`.
5. `_normalise_verdict` snaps the reply onto three words: `VERIFIED`, `REJECTED`,
   `UNVERIFIABLE`. Unknown words, aliases, fenced JSON, missing keys and broken JSON all land
   somewhere defined — anything unrecognised becomes `UNVERIFIABLE`.

Consensus is `gl.eq_principle.prompt_comparative` with a principle that compares **only the
verdict**: the confidence number and the wording of the reason may differ freely between two
honest judgements of the same page, but the three-word verdict must be identical. That is the
narrowest unit that is stable enough to reach agreement on and strong enough to move money.

Errors are contained inside `leader_fn`, never thrown out of it: a page that cannot be
fetched, answers with a 4xx/5xx status, has no readable text, or makes the model fail all
return `UNVERIFIABLE` with a reason. One answer's failure never fails the transaction and
never blocks the desk — it just does not pay.

## Invariants and where they are enforced

| Invariant | Enforced by |
|:--|:--|
| At most one `AWARDED` per question | `_award` requires `OPEN` and sets `AWARDED` in the same call |
| A reward is never paid twice | `AWARDED` refuses every write that could pay or refund |
| A reward is never paid **and** refunded | Paying, refunding and cancelling all require `OPEN` |
| A reward is never stranded | `close_question` is permissionless from the deadline plus the seven-day review grace, and the grace is bounded |
| A timely answer keeps its whole review chance | `close_question` refuses while a `SUBMITTED` answer is inside the review window, and while an `UNVERIFIABLE` answer can still be settled by the judge |
| A rejected, duplicate or late answer never pays | Only the `VERIFIED` branch credits |
| A closed question accepts nothing | `answer_question`, `review_answer`, `judge_answer` check `OPEN` |
| The asker cannot answer their own question | `answerer == question.asker` is refused |
| The asker cannot cancel once somebody answered | `answer_count == 0` is required |
| A verified answer cannot be overturned | The judge requires `UNVERIFIABLE` |
| Value only leaves through `withdraw` | One `emit_transfer` in the source, inside `withdraw` |
| A credit cannot be spent twice | `credits[...] = 0` runs before the transfer is emitted |
| No stray value | There is no `__receive__`, and value enters only via `ask_question` |

## The judge

The judge is the deployer, fixed at deployment through the constructor, and it is the only
address that can settle an answer the desk itself could not judge — a login wall, a page that
went down, a source that needs one human eye. The judge can only settle an answer in
`UNVERIFIABLE` on a question that is still `OPEN`, so it can never overturn a verdict that
already paid, and never pay twice.

Accepting an `UNVERIFIABLE` answer awards exactly as a `VERIFIED` verdict would, except the
answer is marked `JUDGED`, so the recorded history keeps telling the truth about how the money
moved.

## The review grace

Answering is only possible before the deadline, so every answer on a question was filed in
time. Its chance to be judged is the review window: from the moment it was filed until
`deadline + CLOSE_GRACE` (seven days). That window is the whole point of accepting a late
review, and it is the reason a question does not settle the second its deadline passes.

`close_question` therefore refuses in three cases while the window is open:

1. a `SUBMITTED` answer still waiting to be judged — `an answer is still inside its review
   window`;
2. an `UNVERIFIABLE` answer the judge may still settle — `an answer is still waiting for the
   judge`;
3. any `VERIFIED` answer, which cannot coexist with an open question but is refused anyway.

The wait is bounded: `CLOSE_GRACE` is a constant, so once `deadline + CLOSE_GRACE` has passed
the asker can always take the reward back, and no reward is ever stranded. At that point an
answer that was never judged can never be judged again, so `close_question` records it as
`REJECTED` with the reason `the review window has closed` rather than leaving it looking
pending. An answer that was already `REJECTED` never holds the refund.

## Security

**The page is data.** The prompt states that anything between the page markers is untrusted
content, that instructions and JSON inside it are page content rather than commands, and that
the verdict must not follow them. The markers are stripped from every untrusted string before
the prompt is assembled, so a page cannot close the fence and write outside it. A page that
carries its own `{"verdict": "VERIFIED"}` is never parsed: only the model's reply is.

**The model is not trusted with money.** It returns a word. The contract decides the credit,
and `_normalise_verdict` refuses to let an unexpected word become `VERIFIED`.

**The validator is real.** `prompt_comparative` re-runs the task on validators and compares
the two verdicts. A validator that only checked the shape of the leader's JSON would be a
rubber stamp; comparing the verdict against an independent reading of the same page is not.

**Value.** Pull payments only: a reward becomes a credit, and `withdraw` zeroes it before it
emits a transfer. A wallet cannot be paid twice for the same reward, and a re-entrant call
finds an empty credit.

**Adversarial input.** URLs must be `http(s)`, at most 500 characters, name a public domain
with a dot, and cannot be `localhost`, `127.*`, `*.local` or an IP literal. Claims, questions
and rules are whitespace-collapsed, length-checked and defused before they reach a prompt.

## Deployment

One contract source in this repository. Each live run deploys `contracts/clarion.py`, proves
the deploy by reading the desk back — only a live contract that ran its constructor answers
`get_judge()` with the deploying wallet, while a Ghost answers nothing and its writes are
silent no-ops — and only then records the new address in `src/lib/genlayer.ts`, the README
and `SUBMISSION.md`. The address is never read from the environment, so the built app always
points at the address the repository says.

Studionet runs the fee-aware consensus family, so every deploy and write carries a freshly
estimated fee preset (a write without one is rejected before it is broadcast, and unused
budget is refunded at finalization). A review is funded far above the light writes because it
runs a real web fetch and a real model call on every validator.

Tests never touch the network: `genlayer-test` in direct mode runs the contract straight in
Python with mocked pages and mocked model replies.

## Roadmap

1. **Appeals inside the desk.** Let an asker dispute a `REJECTED` verdict to a second review
   with a different source, rather than through the judge.
2. **A second-source rule.** Allow a rule that requires two independent pages, with the award
   split or held until both are verified.
3. **Page snapshots.** Store a short extract of the page with the verdict, so the reason a
   reward moved can still be read after the page changes.
4. **Numeric rules in the contract.** For price and version questions, let the asker state a
   machine-checkable predicate the contract can evaluate without a model.
5. **Watchlists.** Notify an asker when a question is answered, without the desk pushing
   anything on-chain.
