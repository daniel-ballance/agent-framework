"""Project lint for Python SDK usage. Read files on disk, or a fixture on stdin."""

import ast
import sys
from collections.abc import Iterator
from pathlib import Path

BYPASSES = {
    "model_construct",
    "parse_obj",
    "parse_raw",
    "construct",
    "update_forward_refs",
}
RUN_METHODS = {"run", "run_stream", "run_sync", "run_stream_events", "iter"}


def keyword(call: ast.Call, name: str) -> ast.expr | None:
    return next((kw.value for kw in call.keywords if kw.arg == name), None)


def has_budget(call: ast.Call) -> bool:
    limits = keyword(call, "usage_limits")
    if not isinstance(limits, ast.Call) or ast.unparse(limits.func) != "UsageLimits":
        return False
    budget = keyword(limits, "request_limit")
    if isinstance(budget, ast.Constant):
        return type(budget.value) is int and budget.value > 0
    return budget is not None and not isinstance(budget, ast.UnaryOp)


def check_call(node: ast.Call) -> str | None:
    target = node.func
    if not isinstance(target, ast.Attribute):
        return None
    if target.attr in BYPASSES:
        return f"Use Pydantic v2 validation instead of {target.attr}()"
    agent_run = target.attr in RUN_METHODS and (
        ast.unparse(target.value) in {"agent", "assistant"}
        or keyword(node, "deps") is not None
    )
    if (agent_run or target.attr == "dispatch_request") and not has_budget(node):
        return "Give each run an explicit UsageLimits(request_limit=...)"
    return None


def check_tool(node: ast.FunctionDef | ast.AsyncFunctionDef) -> str | None:
    if not any(
        isinstance(d, ast.Call)
        and isinstance(d.func, ast.Attribute)
        and d.func.attr == "tool"
        for d in node.decorator_list
    ):
        return None
    changes = 0
    for call in ast.walk(node):
        if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Attribute):
            continue
        if call.func.attr == "transact":
            return "Tool bypasses Console.change"
        if ast.unparse(call.func) == "console.change":
            changes += 1
            revision = call.args[0] if call.args else keyword(call, "revision")
            if not isinstance(revision, ast.Name) or revision.id != "revision":
                return "Pass the caller's revision"
    # The live registry test independently checks which effects need this input.
    workspace = any(
        arg.arg == "revision" for arg in [*node.args.args, *node.args.kwonlyargs]
    )
    if changes != int(workspace):
        return "Workspace writes go through Console.change exactly once"
    return None


def lint(source: str) -> Iterator[str]:
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Call):
            issue = check_call(node)
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            issue = check_tool(node)
        else:
            continue
        if issue is not None:
            yield f"{node.lineno}: {issue}"


if __name__ == "__main__":
    files = (
        [("stdin", sys.stdin.read())]
        if sys.argv[1:] == ["-"]
        else ((str(p), p.read_text()) for p in Path("src/agent_core").rglob("*.py"))
    )
    errors = [f"{name}:{issue}" for name, source in files for issue in lint(source)]
    if errors:
        sys.exit("\n".join(errors))
