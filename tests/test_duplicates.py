"""The duplicate-source guard: one cited page can never pay twice."""

import helpers as h


def answer_key(question_id, index):
    return question_id + "|" + str(index)


def test_a_verified_source_cannot_pay_twice(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    first = h.answer(direct_vm, contract, question_id, answerer=h.BOB)
    second = h.answer(direct_vm, contract, question_id, answerer=h.CAROL)

    # The desk awards on the first VERIFIED verdict, so an open question and a
    # verified answer cannot coexist through the public API. Build that single
    # state directly so the guard is exercised on its own, and register no web
    # or model mock at all: any nondet work would raise instead of returning.
    contract.answers[answer_key(question_id, first)].status = "VERIFIED"

    h.review(direct_vm, contract, question_id, second)

    recorded = h.answer_of(contract, question_id, second)
    assert recorded["status"] == "REJECTED"
    assert recorded["reason"] == "duplicate source"
    assert h.question_of(contract, question_id)["status"] == "OPEN"
    assert h.credit_of(contract, h.CAROL_SEED) == 0
    assert h.credit_of(contract, h.BOB_SEED) == 0


def test_a_duplicate_rejection_pays_nobody(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    first = h.answer(direct_vm, contract, question_id, answerer=h.BOB)
    second = h.answer(direct_vm, contract, question_id, answerer=h.CAROL)
    contract.answers[answer_key(question_id, first)].status = "VERIFIED"

    h.review(direct_vm, contract, question_id, second)

    assert h.stats_of(contract)["awarded"] == 0
    assert h.stats_of(contract)["total_paid"] == "0"
    assert h.credit_of(contract, h.CAROL_SEED) == 0


def test_the_same_url_may_be_submitted_by_two_wallets(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    first = h.answer(direct_vm, contract, question_id, answerer=h.BOB)
    second = h.answer(direct_vm, contract, question_id, answerer=h.CAROL)

    assert (first, second) == (0, 1)
    assert h.answer_of(contract, question_id, 1)["source_url"] == h.SOURCE_URL


def test_a_rejected_answer_does_not_claim_the_source(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    first = h.answer(direct_vm, contract, question_id, answerer=h.BOB)
    h.mock_review(direct_vm, verdict="REJECTED", reason="the page is a marketing stub")
    h.review(direct_vm, contract, question_id, first)
    assert h.answer_of(contract, question_id, first)["status"] == "REJECTED"

    second = h.answer(direct_vm, contract, question_id, answerer=h.CAROL)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, question_id, second)

    assert h.answer_of(contract, question_id, second)["status"] == "VERIFIED"
    assert h.credit_of(contract, h.CAROL_SEED) == h.GEN


def test_another_questions_verified_source_is_not_a_duplicate(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    first_question, first_index = h.submit_and_review(direct_vm, contract, verdict="VERIFIED")
    assert h.question_of(contract, first_question)["status"] == "AWARDED"

    second_question = h.ask(direct_vm, contract, question="Which plan does the pricing page list?")
    second_index = h.answer(direct_vm, contract, second_question, answerer=h.CAROL)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, second_question, second_index)

    assert h.answer_of(contract, second_question, second_index)["status"] == "VERIFIED"
    assert h.question_of(contract, second_question)["status"] == "AWARDED"
    assert h.credit_of(contract, h.CAROL_SEED) == h.GEN
    assert first_index == 0
