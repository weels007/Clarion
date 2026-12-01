"""Validation at the moment an answer is filed."""

import helpers as h


def test_asker_cannot_answer_their_own_question(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        h.CLAIM,
        h.SOURCE_URL,
        sender=h.ALICE,
    )


def test_one_answer_per_address(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.answer(direct_vm, contract, question_id)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        "A second claim from the same wallet.",
        h.SOURCE_URL,
        sender=h.BOB,
    )


def test_a_second_wallet_can_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    first = h.answer(direct_vm, contract, question_id, answerer=h.BOB)
    second = h.answer(
        direct_vm,
        contract,
        question_id,
        answerer=h.CAROL,
        url=h.SOURCE_URL + "?v=2",
    )
    assert (first, second) == (0, 1)
    assert h.question_of(contract, question_id)["answer_count"] == 2


def test_answer_after_the_deadline_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    h.warp_past(direct_vm, deadline)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        h.CLAIM,
        h.SOURCE_URL,
        sender=h.BOB,
    )


def test_answer_on_an_unknown_question_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.refused(
        direct_vm,
        contract.answer_question,
        "q-999",
        h.CLAIM,
        h.SOURCE_URL,
        sender=h.BOB,
    )


def test_answer_on_a_cancelled_question_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.cancel(direct_vm, contract, question_id)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        h.CLAIM,
        h.SOURCE_URL,
        sender=h.BOB,
    )


def test_non_http_url_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        h.CLAIM,
        "ftp://cloudline.example.com/pricing",
        sender=h.BOB,
    )


def test_localhost_url_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        h.CLAIM,
        "https://localhost/pricing",
        sender=h.BOB,
    )


def test_url_without_a_public_host_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        h.CLAIM,
        "https://pricing",
        sender=h.BOB,
    )


def test_empty_claim_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        "   ",
        h.SOURCE_URL,
        sender=h.BOB,
    )


def test_claim_over_the_limit_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    h.refused(
        direct_vm,
        contract.answer_question,
        question_id,
        "c" * 501,
        h.SOURCE_URL,
        sender=h.BOB,
    )


def test_answer_records_the_submission(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    index = h.answer(direct_vm, contract, question_id)
    recorded = h.answer_of(contract, question_id, index)
    assert recorded["answerer"] == h.hex_address(h.BOB_SEED)
    assert recorded["claim"] == h.CLAIM
    assert recorded["source_url"] == h.SOURCE_URL
    assert recorded["status"] == "SUBMITTED"
    assert recorded["reason"] == ""
    assert recorded["submitted_ts"] > 0
    assert h.question_of(contract, question_id)["answer_count"] == 1
    assert h.answered_count_of(contract, h.BOB_SEED) == 1
    assert h.lookup_of(contract, h.BOB_SEED) == [{"question_id": question_id, "index": 0}]
