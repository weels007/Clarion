"""Deployment and the empty desk."""

import helpers as h


def test_deploy_records_the_judge(direct_deploy):
    contract = h.deploy(direct_deploy)
    assert contract.get_judge() == h.hex_address(h.JUDGE_SEED)


def test_deploy_starts_with_an_empty_desk(direct_deploy):
    contract = h.deploy(direct_deploy)
    assert int(contract.get_question_count()) == 0
    assert h.stats_of(contract) == {
        "questions": 0,
        "awarded": 0,
        "expired": 0,
        "total_paid": "0",
    }


def test_asking_returns_the_first_id(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    assert question_id == "q-1"
    assert int(contract.get_question_count()) == 1


def test_unknown_question_renders_as_null(direct_deploy):
    contract = h.deploy(direct_deploy)
    assert contract.get_question_json("q-404") == "null"


def test_missing_answer_renders_as_null(direct_deploy):
    contract = h.deploy(direct_deploy)
    assert contract.get_answer_json("q-1", 0) == "null"
    assert contract.get_answer_json("q-1", 7) == "null"


def test_a_stranger_has_no_credit_and_no_answers(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask(direct_vm, contract)
    assert h.credit_of(contract, h.DAVE_SEED) == 0
    assert h.answered_count_of(contract, h.DAVE_SEED) == 0
    assert h.lookup_of(contract, h.DAVE_SEED) == []
