"""Closing a question: expiry refunds the asker, cancellation returns the lock."""

import helpers as h


def answer_key(question_id, index):
    return question_id + "|" + str(index)


def test_closing_before_the_deadline_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)


def test_expiry_refunds_the_asker(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 2 * h.GEN
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, reward=reward, deadline=deadline)

    h.warp_past(direct_vm, deadline)
    h.close(direct_vm, contract, question_id)

    recorded = h.question_of(contract, question_id)
    assert recorded["status"] == "EXPIRED"
    assert recorded["note"] == "expired without a valid answer"
    assert recorded["closed_ts"] >= deadline
    assert h.credit_of(contract, h.ALICE_SEED) == reward
    assert h.stats_of(contract)["expired"] == 1
    assert h.stats_of(contract)["total_paid"] == "0"


def test_closing_is_permissionless(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    h.warp_past(direct_vm, deadline)

    h.close(direct_vm, contract, question_id, caller=h.DAVE)

    assert h.question_of(contract, question_id)["status"] == "EXPIRED"
    assert h.credit_of(contract, h.ALICE_SEED) == h.GEN


def test_closing_a_closed_question_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    h.warp_past(direct_vm, deadline)
    h.close(direct_vm, contract, question_id)

    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)


def test_closing_an_awarded_question_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, _index = h.submit_and_review(direct_vm, contract, verdict="VERIFIED")
    deadline = h.question_of(contract, question_id)["deadline"]

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)

    assert h.credit_of(contract, h.ALICE_SEED) == 0
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN


def test_closing_with_a_verified_answer_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)

    # An open question cannot hold a VERIFIED answer through the public API, so
    # build that one state directly to reach the guard on its own.
    contract.answers[answer_key(question_id, index)].status = "VERIFIED"

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)

    assert h.question_of(contract, question_id)["status"] == "OPEN"
    assert h.credit_of(contract, h.ALICE_SEED) == 0


def test_cancelling_refunds_the_asker(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 3 * h.GEN
    question_id = h.ask(direct_vm, contract, reward=reward)

    h.cancel(direct_vm, contract, question_id)

    recorded = h.question_of(contract, question_id)
    assert recorded["status"] == "CANCELLED"
    assert recorded["note"] == "cancelled by the asker before any answer"
    assert h.credit_of(contract, h.ALICE_SEED) == reward


def test_only_the_asker_can_cancel(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(direct_vm, contract.cancel_question, question_id, sender=h.BOB)
    assert h.question_of(contract, question_id)["status"] == "OPEN"


def test_cancelling_after_an_answer_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.answer(direct_vm, contract, question_id)

    h.refused(direct_vm, contract.cancel_question, question_id, sender=h.ALICE)
    assert h.question_of(contract, question_id)["status"] == "OPEN"


def test_cancelling_after_the_deadline_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.cancel_question, question_id, sender=h.ALICE)


# --------------------------------------------------------------------------
# The review grace a timely answer keeps after the deadline.
#
# Answering is only possible before the deadline, so every answer on a question
# was timely, and the seven-day grace after the deadline is the only chance it
# has to be judged. Closing during that grace would refund the asker and destroy
# that chance, so `close_question` waits for the window to close.
# --------------------------------------------------------------------------


def test_a_timely_answer_is_reviewed_after_the_deadline(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)

    # Past the answer deadline, still inside the seven-day review grace.
    h.warp_past(direct_vm, deadline)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, question_id, index)

    assert h.question_of(contract, question_id)["status"] == "AWARDED"
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN
    assert h.credit_of(contract, h.ALICE_SEED) == 0


def test_closing_is_refused_while_a_timely_answer_can_still_be_reviewed(
    direct_vm, direct_deploy
):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)

    assert h.question_of(contract, question_id)["status"] == "OPEN"
    assert h.answer_of(contract, question_id, index)["status"] == "SUBMITTED"
    assert h.credit_of(contract, h.ALICE_SEED) == 0
    assert h.stats_of(contract)["expired"] == 0


def test_the_asker_cannot_close_over_their_own_pending_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 2 * h.GEN
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, reward=reward, deadline=deadline)
    h.answer(direct_vm, contract, question_id)

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.ALICE)

    assert h.question_of(contract, question_id)["status"] == "OPEN"
    assert h.credit_of(contract, h.ALICE_SEED) == 0


def test_closing_is_refused_on_the_last_second_of_the_review_window(
    direct_vm, direct_deploy
):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)

    h.warp_to(direct_vm, deadline + h.CLOSE_GRACE)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)

    # The window is still open, so the answer is still reviewable.
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, question_id, index)
    assert h.question_of(contract, question_id)["status"] == "AWARDED"


def test_closing_is_refused_while_the_judge_can_still_settle(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="UNVERIFIABLE")
    h.review(direct_vm, contract, question_id, index)

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)

    h.judge_answer(
        direct_vm, contract, question_id, index, accept=True, note="checked by hand"
    )
    assert h.question_of(contract, question_id)["status"] == "AWARDED"
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN


def test_closing_after_the_review_window_refunds_the_asker(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 2 * h.GEN
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, reward=reward, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)

    h.warp_to(direct_vm, deadline + h.CLOSE_GRACE + 60)
    h.close(direct_vm, contract, question_id)

    recorded = h.question_of(contract, question_id)
    assert recorded["status"] == "EXPIRED"
    assert recorded["note"] == "expired without a valid answer"
    assert h.credit_of(contract, h.ALICE_SEED) == reward
    assert h.credit_of(contract, h.BOB_SEED) == 0
    assert h.stats_of(contract)["expired"] == 1
    assert h.stats_of(contract)["total_paid"] == "0"

    # The answer was never judged and never can be, so it is recorded as such.
    never_judged = h.answer_of(contract, question_id, index)
    assert never_judged["status"] == "REJECTED"
    assert never_judged["reason"] == "the review window has closed"


def test_a_rejected_answer_does_not_hold_the_refund(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="REJECTED")
    h.review(direct_vm, contract, question_id, index)

    # Nothing is pending any more, so the refund is free to happen.
    h.warp_past(direct_vm, deadline)
    h.close(direct_vm, contract, question_id)

    assert h.question_of(contract, question_id)["status"] == "EXPIRED"
    assert h.credit_of(contract, h.ALICE_SEED) == h.GEN
    assert h.answer_of(contract, question_id, index)["status"] == "REJECTED"


def test_one_rejected_answer_does_not_release_another_pending_one(
    direct_vm, direct_deploy
):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)

    judged = h.answer(direct_vm, contract, question_id, answerer=h.BOB)
    h.mock_review(direct_vm, verdict="REJECTED")
    h.review(direct_vm, contract, question_id, judged)

    pending = h.answer(direct_vm, contract, question_id, answerer=h.CAROL)

    h.warp_past(direct_vm, deadline)
    h.refused(direct_vm, contract.close_question, question_id, sender=h.DAVE)

    assert h.answer_of(contract, question_id, judged)["status"] == "REJECTED"
    assert h.answer_of(contract, question_id, pending)["status"] == "SUBMITTED"
    assert h.question_of(contract, question_id)["status"] == "OPEN"
    assert h.credit_of(contract, h.ALICE_SEED) == 0

    # The second answer keeps its own chance: reviewed after the deadline, it pays.
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, question_id, pending)
    assert h.question_of(contract, question_id)["status"] == "AWARDED"
    assert h.credit_of(contract, h.CAROL_SEED) == h.GEN
    assert h.credit_of(contract, h.BOB_SEED) == 0
