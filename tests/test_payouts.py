"""Credits, pull payments and the guarantee that a reward is paid once."""

import helpers as h


def test_the_winner_is_credited_exactly_the_reward(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 4 * h.GEN
    question_id = h.ask(direct_vm, contract, reward=reward)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="VERIFIED")

    h.review(direct_vm, contract, question_id, index)

    assert h.credit_of(contract, h.BOB_SEED) == reward
    assert h.credit_of(contract, h.CAROL_SEED) == 0
    assert h.credit_of(contract, h.ALICE_SEED) == 0


def test_the_reward_is_credited_only_once(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = h.submit_and_review(direct_vm, contract, verdict="VERIFIED")
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN

    h.mock_review(direct_vm, verdict="VERIFIED")
    h.refused(direct_vm, contract.review_answer, question_id, index, sender=h.CAROL)

    assert h.credit_of(contract, h.BOB_SEED) == h.GEN
    assert h.question_of(contract, question_id)["status"] == "AWARDED"


def test_a_rejected_answer_never_pays(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="REJECTED")

    h.review(direct_vm, contract, question_id, index)

    assert h.credit_of(contract, h.BOB_SEED) == 0
    assert h.stats_of(contract)["total_paid"] == "0"


def test_an_unverifiable_answer_never_pays(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="UNVERIFIABLE")

    h.review(direct_vm, contract, question_id, index)

    assert h.credit_of(contract, h.BOB_SEED) == 0
    assert h.stats_of(contract)["total_paid"] == "0"


def test_withdraw_clears_the_credit_before_paying(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = h.submit_and_review(direct_vm, contract, verdict="VERIFIED")
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN

    # The direct runner has no chain layer, so the payout at the end of
    # `withdraw` may abort the call. The zeroing in front of it must stand
    # either way: that is the anti re-entrancy rule.
    h.attempt_withdraw(direct_vm, contract, caller=h.BOB)

    assert h.credit_of(contract, h.BOB_SEED) == 0


def test_a_second_withdraw_is_refused_once_the_credit_is_cleared(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.submit_and_review(direct_vm, contract, verdict="VERIFIED")
    h.attempt_withdraw(direct_vm, contract, caller=h.BOB)

    h.refused(direct_vm, contract.withdraw, sender=h.BOB)
    assert h.credit_of(contract, h.BOB_SEED) == 0


def test_withdraw_without_a_credit_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    h.ask(direct_vm, contract)
    h.refused(direct_vm, contract.withdraw, sender=h.DAVE)


def test_stats_track_the_award(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    reward = 2 * h.GEN
    question_id = h.ask(direct_vm, contract, reward=reward)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, question_id, index)

    stats = h.stats_of(contract)
    assert stats["questions"] == 1
    assert stats["awarded"] == 1
    assert stats["expired"] == 0
    assert stats["total_paid"] == str(reward)
