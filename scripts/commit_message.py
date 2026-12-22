"""Check Conventional Commits in a message file, or in a range such as main..HEAD."""

import re
import subprocess
import sys
from pathlib import Path

TYPES = "build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test"
SUBJECT = re.compile(rf"(?:{TYPES})(?:\([^()A-Z]+\))?!?: \S(?:.*[^.\s])?")
MAX_SUBJECT = 100


def problem(message: str) -> str | None:
    subject, _, rest = message.strip().partition("\n")
    if not SUBJECT.fullmatch(subject):
        return "Write the subject as 'type(scope): description' with no final period"
    if len(subject) > MAX_SUBJECT:
        return f"Keep the subject within {MAX_SUBJECT} characters"
    if rest and not rest.startswith("\n"):
        return "Leave a blank line after the subject"
    return None


def messages(target: str) -> list[str]:
    if ".." not in target:
        draft = Path(target).read_text(encoding="utf-8").partition("\n# ---")[0]
        kept = [line for line in draft.splitlines() if not line.startswith("#")]
        return ["\n".join(kept)]
    log = subprocess.run(
        ["git", "log", "--no-merges", "--format=%B%x00", target, "--"],
        text=True,
        stdout=subprocess.PIPE,
        check=True,
    )
    return [m for m in log.stdout.split("\0") if m.strip()]


if __name__ == "__main__":
    errors = [
        f"{issue}: {message.strip().partition(chr(10))[0]!r}"
        for message in messages(sys.argv[1])
        if (issue := problem(message)) is not None
    ]
    if errors:
        sys.exit("\n".join(errors))
