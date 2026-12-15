"""Make inline opt-outs fail the same local and CI check, even when effective."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PYTHON = re.compile(
    r"#\s*(?:(?:ruff|flake8):\s*)?(?:noqa\b|(?:ty|type|pyright):\s*ignore\b)", re.I
)
WEB = re.compile(
    r"(?:/[/\*]+|^\s*\*)\s*(?:(?:eslint|oxlint)-disable\b|@ts-(?:ignore|expect-error|nocheck)\b)",
    re.I,
)


def test_sources_have_no_inline_suppressions() -> None:
    files = [
        path
        for folder in (
            "src",
            "tests",
            "verification",
            "scripts",
            "agent-web/src",
            "agent-web/rehearsal",
        )
        for path in (ROOT / folder).rglob("*")
    ]
    files.extend((ROOT / "agent-web").glob("*"))
    violations = []
    for path in files:
        if not path.is_file() or path.suffix not in {
            ".py",
            ".pyi",
            ".ts",
            ".tsx",
            ".js",
            ".jsx",
            ".mjs",
            ".cjs",
            ".mts",
            ".cts",
        }:
            continue
        pattern = PYTHON if path.suffix in {".py", ".pyi"} else WEB
        for number, line in enumerate(path.read_text().splitlines(), 1):
            if pattern.search(line):
                violations.append(f"{path.relative_to(ROOT)}:{number}")
    assert not violations, violations
