"""Structural rules: the invariants must be visible in the source, not just in tests."""

import ast
import re
from pathlib import Path

import helpers as h

HEADER = (
    '# { "Depends": "py-genlayer:'
    "1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }'
)

SOURCE = Path(h.CONTRACT_PATH).read_text(encoding="utf-8")
TREE = ast.parse(SOURCE)
MAPS = {"questions", "answers", "credits", "counters"}
READ_HELPERS = {"_question_or_fail", "_answer_or_fail"}


def clarion():
    for node in TREE.body:
        if isinstance(node, ast.ClassDef) and node.name == "Clarion":
            return node
    raise AssertionError("the Clarion contract class is missing")


def methods():
    return {node.name: node for node in clarion().body if isinstance(node, ast.FunctionDef)}


def span(func):
    start = min([decorator.lineno for decorator in func.decorator_list] + [func.lineno])
    return start, func.end_lineno


def is_self_map(node):
    return (
        isinstance(node, ast.Attribute)
        and isinstance(node.value, ast.Name)
        and node.value.id == "self"
        and node.attr in MAPS
    )


def calls_read_helper(func):
    for node in ast.walk(func):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            if node.func.attr in READ_HELPERS:
                return True
    return False


def test_the_runner_hash_is_pinned():
    assert SOURCE.splitlines()[0] == HEADER
    assert "py-genlayer:latest" not in SOURCE


def test_storage_is_flat():
    for node in TREE.body:
        if isinstance(node, ast.ClassDef) and node.name in {"Question", "Answer"}:
            for item in node.body:
                if isinstance(item, ast.AnnAssign):
                    annotation = ast.unparse(item.annotation)
                    assert "TreeMap" not in annotation
                    assert "DynArray" not in annotation


def test_nondet_calls_live_only_inside_the_review_block():
    start, end = span(methods()["review_answer"])
    for number, line in enumerate(SOURCE.splitlines(), start=1):
        if "gl.nondet" in line:
            assert start <= number <= end, line


def test_the_leader_function_touches_no_contract_state():
    leader = None
    for node in ast.walk(methods()["review_answer"]):
        if isinstance(node, ast.FunctionDef) and node.name == "leader_fn":
            leader = node
    assert leader is not None, "review_answer must define leader_fn"

    for node in ast.walk(leader):
        assert not (isinstance(node, ast.Name) and node.id == "self")
        assert not isinstance(node, (ast.Global, ast.Nonlocal))

    returns = [node for node in ast.walk(leader) if isinstance(node, ast.Return)]
    assert returns
    for node in returns:
        assert isinstance(node.value, ast.Dict), "leader_fn must return plain JSON objects"


def test_every_map_read_is_membership_checked():
    for name, func in methods().items():
        reads = set()
        guards = set()
        for node in ast.walk(func):
            if isinstance(node, ast.Subscript) and is_self_map(node.value):
                if isinstance(node.ctx, ast.Load):
                    reads.add(node.value.attr)
            if isinstance(node, ast.Compare):
                for operator, comparator in zip(node.ops, node.comparators):
                    if isinstance(operator, (ast.In, ast.NotIn)) and is_self_map(comparator):
                        guards.add(comparator.attr)
        unguarded = reads - guards
        if unguarded:
            assert calls_read_helper(func), (
                name + " reads " + str(sorted(unguarded)) + " without a membership check"
            )


def test_no_dunder_public_names_and_no_receive_handler():
    for name in methods():
        if name.startswith("__"):
            assert name == "__init__", name
    assert "__receive__" not in SOURCE
    assert "__handle_undefined_method__" not in SOURCE


def test_value_leaves_only_through_withdraw():
    start, end = span(methods()["withdraw"])
    hits = [
        number
        for number, line in enumerate(SOURCE.splitlines(), start=1)
        if "emit_transfer" in line
    ]
    assert len(hits) == 1
    assert start <= hits[0] <= end


def test_only_asking_for_a_fact_takes_payment():
    payable_lines = [
        number
        for number, line in enumerate(SOURCE.splitlines(), start=1)
        if "gl.public.write.payable" in line
    ]
    assert len(payable_lines) == 1
    start, end = span(methods()["ask_question"])
    assert start <= payable_lines[0] <= end


def test_the_documented_methods_are_public_views():
    public = set(methods())
    required = {
        "get_judge",
        "get_question_count",
        "get_question_json",
        "get_answer_json",
        "get_credit_of",
        "get_stats",
    }
    assert required <= public

    for name in required:
        decorators = [ast.unparse(node) for node in methods()[name].decorator_list]
        assert "gl.public.view" in decorators, name

    writes = {
        "ask_question",
        "answer_question",
        "review_answer",
        "judge_answer",
        "close_question",
        "cancel_question",
        "withdraw",
    }
    assert writes <= public
    for name in writes:
        decorators = [ast.unparse(node) for node in methods()[name].decorator_list]
        assert any(item.startswith("gl.public.write") for item in decorators), name


def test_statuses_are_written_from_constants():
    assert re.search(r'\.status\s*=\s*"', SOURCE) is None
    for name in (
        "QUESTION_OPEN",
        "QUESTION_AWARDED",
        "QUESTION_CANCELLED",
        "QUESTION_EXPIRED",
        "ANSWER_SUBMITTED",
        "ANSWER_VERIFIED",
        "ANSWER_REJECTED",
        "ANSWER_UNVERIFIABLE",
        "ANSWER_JUDGED",
    ):
        assert re.search('^' + name + r' = "[A-Z]+"$', SOURCE, re.MULTILINE), name
