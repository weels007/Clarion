"""The judge: the deployer, the only wallet that can settle an UNVERIFIABLE answer."""

import helpers as h


def unverifiable_answer(direct_vm, contract):
    """Ask, answer, and review into the one state the judge may settle."""
    question_id = h.ask(direct_vm, contract)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="UNVERIFIABLE", reason="the page is a login wall")
    h.review(direct_vm, contract, question_id, index)
    assert h.answer_of(contract, question_id, index)["status"] == "UNVERIFIABLE"
    return question_id, index


def test_the_judge_accepts_an_unverifiable_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = unverifiable_answer(direct_vm, contract)

    h.judge_answer(direct_vm, contract, question_id, index, accept=True, note="manual check")

    assert h.answer_of(contract, question_id, index)["status"] == "JUDGED"
    assert h.question_of(contract, question_id)["status"] == "AWARDED"
    assert h.question_of(contract, question_id)["winner_index"] == index
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN


def test_the_judge_rejects_an_unverifiable_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = unverifiable_answer(direct_vm, contract)

    h.judge_answer(direct_vm, contract, question_id, index, accept=False, note="not proven")

    assert h.answer_of(contract, question_id, index)["status"] == "REJECTED"
    assert h.question_of(contract, question_id)["status"] == "OPEN"
    assert h.credit_of(contract, h.BOB_SEED) == 0


def test_a_non_judge_is_refused(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = unverifiable_answer(direct_vm, contract)

    with direct_vm.expect_revert():
        with direct_vm.prank(h.CAROL):
            contract.judge_answer(question_id, index, True, "let me pay myself")

    assert h.answer_of(contract, question_id, index)["status"] == "UNVERIFIABLE"
    assert h.credit_of(contract, h.CAROL_SEED) == 0


def test_the_judge_cannot_overturn_a_verified_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="VERIFIED")
    h.review(direct_vm, contract, question_id, index)

    h.refused(
        direct_vm,
        contract.judge_answer,
        question_id,
        index,
        False,
        "no",
        sender=h.JUDGE,
    )

    assert h.answer_of(contract, question_id, index)["status"] == "VERIFIED"
    assert h.credit_of(contract, h.BOB_SEED) == h.GEN


def test_the_judge_cannot_settle_a_submitted_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id = h.ask(direct_vm, contract)
    index = h.answer(direct_vm, contract, question_id)

    h.refused(
        direct_vm,
        contract.judge_answer,
        question_id,
        index,
        True,
        "",
        sender=h.JUDGE,
    )

    assert h.answer_of(contract, question_id, index)["status"] == "SUBMITTED"


def test_the_judge_cannot_act_after_expiry(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    deadline = h.now_ts() + h.HOUR + 5
    question_id = h.ask(direct_vm, contract, deadline=deadline)
    index = h.answer(direct_vm, contract, question_id)
    h.mock_review(direct_vm, verdict="UNVERIFIABLE")
    h.review(direct_vm, contract, question_id, index)

    # While the review window is open the judge may still settle the answer, so
    # the question cannot be expired until that window has closed.
    h.warp_to(direct_vm, deadline + h.CLOSE_GRACE + 60)
    h.close(direct_vm, contract, question_id)

    h.refused(
        direct_vm,
        contract.judge_answer,
        question_id,
        index,
        True,
        "too late",
        sender=h.JUDGE,
    )

    assert h.credit_of(contract, h.BOB_SEED) == 0
    assert h.credit_of(contract, h.ALICE_SEED) == h.GEN


def test_the_judge_note_is_stored_on_the_answer(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = unverifiable_answer(direct_vm, contract)

    h.judge_answer(
        direct_vm,
        contract,
        question_id,
        index,
        accept=True,
        note="the URL now serves a readable price table",
    )

    recorded = h.answer_of(contract, question_id, index)
    assert recorded["reason"] == "the URL now serves a readable price table"
    assert h.question_of(contract, question_id)["note"] == recorded["reason"]


def test_a_judged_award_is_paid_once(direct_vm, direct_deploy):
    contract = h.deploy(direct_deploy)
    question_id, index = unverifiable_answer(direct_vm, contract)
    h.judge_answer(direct_vm, contract, question_id, index, accept=True, note="manual check")

    h.refused(
        direct_vm,
        contract.judge_answer,
        question_id,
        index,
        True,
        "again",
        sender=h.JUDGE,
    )

    assert h.credit_of(contract, h.BOB_SEED) == h.GEN
    assert h.stats_of(contract)["total_paid"] == str(h.GEN)
