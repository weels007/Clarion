"""Validation at the moment a question is opened."""

import helpers as h


def test_empty_rule_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, rule="")


def test_whitespace_rule_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, rule="   \n\t  ")


def test_rule_over_the_limit_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, rule="r" * 701)


def test_rule_at_the_limit_is_accepted(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract, rule="r" * 700)
    assert len(h.question_of(contract, question_id)["rule"]) == 700


def test_empty_question_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, question="")


def test_question_over_the_limit_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, question="q" * 281)


def test_question_at_the_limit_is_accepted(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract, question="q" * 280)
    assert len(h.question_of(contract, question_id)["question"]) == 280


def test_zero_reward_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, reward=0)


def test_deadline_under_one_hour_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, deadline=h.now_ts() + 600)


def test_deadline_at_the_minimum_is_accepted(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    assert h.question_of(contract, question_id)["deadline"] == deadline


def test_deadline_beyond_thirty_days_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask_refused(direct_vm, contract, deadline=h.now_ts() + 31 * h.DAY)


def test_question_records_the_asker_and_the_reward(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 3 * h.GEN
    question_id = h.ask(direct_vm, contract, reward=reward * 2)
    recorded = h.question_of(contract, question_id)
    assert recorded["asker"] == h.hex_address(h.ALICE_SEED)
    assert recorded["reward"] == str(reward * 2)
    assert recorded["status"] == "OPEN"
    assert recorded["answer_count"] == 0
    assert recorded["winner_index"] == -1
    assert recorded["closed_ts"] == 0


def test_ids_increment_and_questions_stay_separate(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    first = h.ask(direct_vm, contract, question="Which release does the changelog list?")
    second = h.ask(direct_vm, contract, question="What does the licence page say?")
    assert (first, second) == ("q-1", "q-2")
    assert int(contract.get_question_count()) == 2
    assert h.question_of(contract, first)["question"] != h.question_of(contract, second)["question"]
