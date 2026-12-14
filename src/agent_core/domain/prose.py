"""Helpers for writing built-in Note text.

Notes are plain text with a few Markdown-like markers (see
``agent-web/src/lib/note.ts``). ``prose`` lets the source wrap at a readable
width; ``excerpt`` quotes real lines from this repository so that an
explanation cannot drift from the code it describes.
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
_MARKERS = ("## ", "### ", "- ", "> ")
_CLOSERS = {")", "),", "]", "],", "}", "},", ");", "});"}


def prose(text: str) -> str:
    """Join hard-wrapped lines into one line per paragraph, item or callout."""
    blocks: list[str] = []
    for raw in text.strip().splitlines():
        line = raw.strip()
        if not line:
            blocks.append("")
        elif (
            blocks
            and blocks[-1]
            and not blocks[-1].startswith("#")
            and not line.startswith(_MARKERS)
        ):
            blocks[-1] += " " + line
        else:
            blocks.append(line)
    return "\n".join(blocks)


def excerpt(path: str, start: str, end: str) -> str:
    """Quote ``path`` from the line containing ``start`` to the one containing ``end``.

    Returns a fenced block captioned with the path. Outside a source checkout
    (or once an anchor is gone) it degrades to a pointer;
    ``tests/test_domain.py`` fails if that happens in the repository.
    """
    try:
        lines = (ROOT / path).read_text(encoding="utf-8").splitlines()
        first = next(i for i, line in enumerate(lines) if start in line)
        last = next(i for i in range(first, len(lines)) if end in lines[i])
    except OSError, StopIteration:
        return f"See `{path}`."
    # Take any closing brackets that finish the last statement.
    while last + 1 < len(lines) and lines[last + 1].strip() in _CLOSERS:
        last += 1
    body = lines[first : last + 1]
    indent = min(len(line) - len(line.lstrip()) for line in body if line.strip())
    return "\n".join([f"```{path}", *(line[indent:] for line in body), "```"])
