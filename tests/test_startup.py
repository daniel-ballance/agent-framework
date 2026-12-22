"""Deterministic `sys.modules` startup-budget test."""

import json
import subprocess
import sys

FORBIDDEN = ("fastapi", "uvicorn", "pydantic_settings")


def test_leaf_package_import_stays_lazy() -> None:
    code = "import json, sys; import agent_core; print(json.dumps(sorted(sys.modules)))"
    proc = subprocess.run(
        [sys.executable, "-c", code],
        text=True,
        capture_output=True,
        check=True,
    )
    loaded = set(json.loads(proc.stdout))
    eager = [mod for mod in FORBIDDEN if mod in loaded]
    assert eager == [], f"Leaf import eagerly loaded: {eager}"
