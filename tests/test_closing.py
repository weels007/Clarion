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
