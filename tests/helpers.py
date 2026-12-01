"""Shared constants, builders and call helpers for the Clarion suite.

Everything here is deterministic: wallets come from fixed seeds (the same
sha256-truncated scheme the direct runner uses for `create_address`), and time
is read through the runner's clock so `vm.warp` moves the contract and the
tests together.
"""

import datetime as _dt
import hashlib
import json
import os
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
CONTRACT_PATH = str(REPO_ROOT / "contracts" / "clarion.py")

# The GenVM release whose py-genlayer runner the contract header pins. The
# direct runner takes it per deploy, so every test loads the same SDK instead
# of resolving the newest release on its own. CLARION_SDK_VERSION overrides it,
# which is how CI can point at the release it primed into the runner cache.
SDK_VERSION = os.environ.get("CLARION_SDK_VERSION", "v0.2.16")

GEN = 10 ** 18
HOUR = 3600
DAY = 86400
CLOSE_GRACE = 7 * DAY

# Wallet seeds. `seed_address` mirrors the runner's `create_address`, so these
# bytes can be handed straight to `vm.sender` / `vm.prank`.
JUDGE_SEED = "clarion-judge"
ALICE_SEED = "alice"
BOB_SEED = "bob"
CAROL_SEED = "carol"
DAVE_SEED = "dave"
ERIN_SEED = "erin"

JUDGE = hashlib.sha256(JUDGE_SEED.encode()).digest()[:20]
ALICE = hashlib.sha256(ALICE_SEED.encode()).digest()[:20]
BOB = hashlib.sha256(BOB_SEED.encode()).digest()[:20]
CAROL = hashlib.sha256(CAROL_SEED.encode()).digest()[:20]
DAVE = hashlib.sha256(DAVE_SEED.encode()).digest()[:20]
ERIN = hashlib.sha256(ERIN_SEED.encode()).digest()[:20]

# The desk content used by most tests.
QUESTION = "What does Cloudline's pricing page say today about the Team plan?"
RULE = "The page must state the monthly price of the Team plan in US dollars."
CLAIM = "The Team plan costs 49 USD per seat per month."
SOURCE_URL = "https://cloudline.example.com/pricing"
PAGE_BODY = "Cloudline pricing. Team plan: 49 USD per seat per month, billed monthly."


# --------------------------------------------------------------------------
# Wallets and time
# --------------------------------------------------------------------------


def seed_address(seed: str) -> bytes:
    """The runner's deterministic 20-byte address for a seed string."""
    return hashlib.sha256(seed.encode()).digest()[:20]


def hex_address(seed: str) -> str:
    """`0x`-prefixed hex for a seed, for string arguments and view calls."""
    return "0x" + seed_address(seed).hex()


def now_ts() -> int:
    """Current time on the runner's clock (follows `vm.warp`)."""
    return int(_dt.datetime.now(_dt.timezone.utc).timestamp())


def warp_to(vm, timestamp: int) -> None:
    """Move the runner's block clock to a unix timestamp."""
    moment = _dt.datetime.fromtimestamp(int(timestamp), _dt.timezone.utc)
    vm.warp(moment.isoformat().replace("+00:00", "Z"))


def warp_past(vm, timestamp: int, extra: int = 60) -> None:
    """Move the clock to just after a deadline."""
    warp_to(vm, int(timestamp) + extra)


# --------------------------------------------------------------------------
# Deployment and write helpers
# --------------------------------------------------------------------------


def deploy(direct_deploy, *, judge_seed: str = JUDGE_SEED):
    """Deploy the desk with `judge_seed` as the only address that can judge."""
    return direct_deploy(
        CONTRACT_PATH,
        hex_address(judge_seed),
        sdk_version=SDK_VERSION,
    )


def ask(
    vm,
    contract,
    *,
    asker=ALICE,
    reward=GEN,
    question=QUESTION,
    rule=RULE,
    deadline=None,
):
    """Open a question with `reward` wei locked behind it."""
    if deadline is None:
        deadline = now_ts() + DAY
    vm.value = reward
    try:
        with vm.prank(asker):
            return contract.ask_question(question, rule, deadline)
    finally:
        vm.value = 0


def ask_refused(
    vm,
    contract,
    *,
    asker=ALICE,
    reward=GEN,
    question=QUESTION,
    rule=RULE,
    deadline=None,
):
    """Open a question and assert that the desk refuses it."""
    if deadline is None:
        deadline = now_ts() + DAY
    with vm.expect_revert():
        vm.value = reward
        try:
            with vm.prank(asker):
                contract.ask_question(question, rule, deadline)
        finally:
            vm.value = 0


def answer(
    vm,
    contract,
    question_id,
    *,
    answerer=BOB,
    claim=CLAIM,
    url=SOURCE_URL,
):
    """File an answer and return its index inside the question."""
    with vm.prank(answerer):
        contract.answer_question(question_id, claim, url)
    return question_of(contract, question_id)["answer_count"] - 1


def review(vm, contract, question_id, index, *, reviewer=CAROL):
    with vm.prank(reviewer):
        contract.review_answer(question_id, index)


def judge_answer(vm, contract, question_id, index, *, accept, note="", judge=JUDGE):
    with vm.prank(judge):
        contract.judge_answer(question_id, index, accept, note)


def close(vm, contract, question_id, *, caller=CAROL):
    with vm.prank(caller):
        contract.close_question(question_id)


def cancel(vm, contract, question_id, *, asker=ALICE):
    with vm.prank(asker):
        contract.cancel_question(question_id)


def attempt_withdraw(vm, contract, *, caller=BOB):
    """Try to withdraw a credit and report whether the payout completed.

    The direct runner has no chain layer, so the EVM payout at the end of
    `withdraw` may abort the call. The accounting in front of it is
    deterministic either way, which is what the suite asserts on.
    """
    try:
        with vm.prank(caller):
            contract.withdraw()
        return True
    except Exception:
        return False


def refused(vm, action, *args, sender=None, **kwargs):
    """Assert that the desk refuses a call."""
    with vm.expect_revert():
        if sender is None:
            action(*args, **kwargs)
        else:
            with vm.prank(sender):
                action(*args, **kwargs)


# --------------------------------------------------------------------------
# Views
# --------------------------------------------------------------------------


def question_of(contract, question_id):
    return json.loads(contract.get_question_json(question_id))


def answer_of(contract, question_id, index):
    return json.loads(contract.get_answer_json(question_id, index))


def stats_of(contract):
    return json.loads(contract.get_stats())


def credit_of(contract, seed):
    return int(contract.get_credit_of(hex_address(seed)))


def answered_count_of(contract, seed):
    return int(contract.get_answered_count(hex_address(seed)))


def lookup_of(contract, seed):
    return json.loads(contract.get_answer_lookup(hex_address(seed)))


def status_of(contract, question_id):
    return question_of(contract, question_id)["status"]


# --------------------------------------------------------------------------
# Web and model mocks
# --------------------------------------------------------------------------


def page_html(body: str = PAGE_BODY, title: str = "Pricing") -> str:
    """A small but realistic page, with markup a reviewer must see through."""
    return (
        "<!doctype html><html><head><title>"
        + title
        + "</title><style>body{font-family:serif}</style>"
        + "<script>window.dataLayer=[];console.log('tracking');</script>"
        + "</head><body><header><nav>Home Pricing Contact</nav></header>"
        + "<main><h1>Pricing</h1><p>"
        + body
        + "</p></main><footer>&copy; Cloudline</footer></body></html>"
    )


def mock_page(vm, *, url: str = SOURCE_URL, body: str = PAGE_BODY, status: int = 200, pattern=None):
    """Serve `body` for `url` (by default the standard cited source)."""
    vm.mock_web(pattern or re.escape(url), {"status": status, "body": page_html(body)})


def mock_model(
    vm,
    *,
    verdict: str = "VERIFIED",
    confidence: int = 90,
    reason: str = "the page states the claim",
    pattern: str = r".*",
    raw=None,
):
    """Answer the review prompt, either with a JSON object or with raw text."""
    if raw is None:
        raw = json.dumps({"verdict": verdict, "confidence": confidence, "reason": reason})
    vm.mock_llm(pattern, raw)


def mock_review(vm, *, verdict: str = "VERIFIED", reason: str = "the page states the claim", body: str = PAGE_BODY):
    """Mock both halves of one review: the page and the model.

    Earlier mocks are cleared first. The runner answers with the *first* mock
    whose pattern matches, so a mock left over from an earlier review in the
    same test would otherwise answer for this one.
    """
    vm.clear_mocks()
    mock_page(vm, body=body)
    mock_model(vm, verdict=verdict, reason=reason)


def submit_and_review(vm, contract, *, verdict="VERIFIED", reason="the page states the claim"):
    """Whole happy path: ask, answer, review. Returns (question id, index)."""
    question_id = ask(vm, contract)
    index = answer(vm, contract, question_id)
    mock_review(vm, verdict=verdict, reason=reason)
    review(vm, contract, question_id, index)
    return question_id, index
