"""Whole-desk runs: one question end to end, then two, then the accounting."""

import helpers as h


def test_a_question_runs_from_creation_to_a_withdrawn_payout(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 2 * h.GEN

    question_id = h.ask(direct_vm, contract, reward=reward)
    assert h.question_of(contract, question_id)["status"] == "OPEN"

    index = h.answer(direct_vm, contract, question_id)
    assert h.answer_of(contract, question_id, index)["status"] == "SUBMITTED"

    h.mock_review(direct_vm, verdict="VERIFIED", reason="the page states 49 USD per seat")
    h.review(direct_vm, contract, question_id, index)

    recorded = h.question_of(contract, question_id)
    assert recorded["status"] == "AWARDED"
    assert recorded["winner_index"] == index
    assert recorded["note"] == "the page states 49 USD per seat"
    assert recorded["closed_ts"] > 0
    assert h.credit_of(contract, h.BOB_SEED) == reward

    h.attempt_withdraw(direct_vm, contract, caller=h.BOB)
    assert h.credit_of(contract, h.BOB_SEED) == 0

    stats = h.stats_of(contract)
    assert stats["questions"] == 1
    assert stats["awarded"] == 1
    assert stats["expired"] == 0
    assert stats["total_paid"] == str(reward)


def test_two_questions_in_sequence_keep_separate_accounting(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)

    awarded_id = h.ask(direct_vm, contract, reward=h.GEN)
    index = h.answer(direct_vm, contract, awarded_id)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, awarded_id, index)

    deadline = h.now_ts() + h.HOUR + 5
    expiring_id = h.ask(
        direct_vm,
        contract,
        reward=2 * h.GEN,
        deadline=deadline,
        question="What does the licence page say about redistribution?",
    )
    h.warp_past(direct_vm, deadline)
    h.close(direct_vm, contract, expiring_id)

    assert h.question_of(contract, awarded_id)["status"] == "AWARDED"
    assert h.question_of(contract, expiring_id)["status"] == "EXPIRED"
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN
    assert h.credit_of(contract, h.ALICE_SEED) == 2 * h.GEN

    stats = h.stats_of(contract)
    assert stats["questions"] == 2
    assert stats["awarded"] == 1
    assert stats["expired"] == 1
    assert stats["total_paid"] == str(h.GEN)


def test_a_reward_is_never_paid_and_refunded_at_the_same_time(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    locked = 0

    won = h.ask(direct_vm, contract, reward=h.GEN)
    locked += h.GEN
    index = h.answer(direct_vm, contract, won)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, won, index)

    deadline = h.now_ts() + h.HOUR + 5
    refunded = h.ask(
        direct_vm,
        contract,
        reward=3 * h.GEN,
        deadline=deadline,
        question="What does the changelog list for this release?",
    )
    locked += 3 * h.GEN
    h.warp_past(direct_vm, deadline)
    h.close(direct_vm, contract, refunded)

    paid = int(h.stats_of(contract)["total_paid"])
    winner_credit = h.credit_of(contract, h.BOB_SEED)
    asker_credit = h.credit_of(contract, h.ALICE_SEED)

    assert paid == h.GEN
    assert winner_credit == h.GEN
    assert asker_credit == 3 * h.GEN
    assert paid + asker_credit <= locked
    # The awarded question holds nothing back, and the expired one refunded in full.
    assert h.question_of(contract, won)["note"] != h.question_of(contract, refunded)["note"]
