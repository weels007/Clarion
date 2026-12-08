# What changed

Request: keep the seven-day review grace for timely pending answers;
`close_question` must not refund while a timely answer still has that chance.

- `contracts/clarion.py`, `close_question`: while the window is open
  (`now <= deadline + CLOSE_GRACE`) it refuses when an answer is `SUBMITTED`
  or `UNVERIFIABLE` (waiting for the judge). After the window it refunds as
  before, and an answer never judged is marked `REJECTED`.
- `tests/test_closing.py`: 8 regression tests - review after the deadline
  pays; close refused during the grace (stranger, asker, last second, where
  review still works); judge window kept; refund after the window; a rejected
  answer holds nothing. 103 tests green.
- `src/pages/Question.tsx`, `src/lib/errors.ts`: the close button waits,
  says why, and both refusals are translated.
- Live: close refused on chain, answer held, reviewed after the deadline
  (VERIFIED, 1 GEN), then the refund. Desk
  `0xb1A7012039b3BC8697F734538E588A5f4Fd81b59`.
