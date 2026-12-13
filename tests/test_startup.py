"""Deterministic `sys.modules` startup-budget test."""

import json
import subprocess
import sys
import tomllib
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]


def _leaf_import_budget() -> tuple[str, tuple[str, ...]]:
    raw = (_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    perf = tomllib.loads(raw)["tool"]["hypragent"]["perf"]
    for rule in perf["import_budgets"]:
        if rule.get("name") == "leaf-import":
            forbid = tuple(str(mod) for mod in rule["forbid"])
            return str(rule["import_module"]), forbid
    msg = "Missing `leaf-import` entry in pyproject.toml"
    raise AssertionError(msg)


def test_leaf_package_import_stays_lazy() -> None:
    pkg, forbidden = _leaf_import_budget()
    code = (
        "import importlib, json, sys; "
        f"importlib.import_module({pkg!r}); "
        "print(json.dumps(sorted(sys.modules)))"
    )
    proc = subprocess.run(
        [sys.executable, "-c", code],
        text=True,
        capture_output=True,
        check=True,
    )
    loaded = set(json.loads(proc.stdout))
    eager = [mod for mod in forbidden if mod in loaded]
    assert eager == [], f"Leaf import eagerly loaded: {eager}"
