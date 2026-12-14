"""Row forms that the browser builds from a tool's own schema.

A form tool is an ordinary typed MCP tool that also carries a ``Binding`` in
its metadata under ``FORM_META``. The binding says which dataset the tool
edits, which argument identifies the row, and which argument maps to which
column. The browser reads it from ``tools/list`` and renders a dialog from the
tool's JSON Schema (``agent-web/src/catalog/Records.tsx``), so adding a row
action never needs frontend code.

    @server.tool(title="Update demo", meta={FORM_META: DEMO})
    def update_demo_status(revision: int, demo: Literal[...], status: Literal[...]):
        return console.change(revision, lambda ws: edit_row(ws, DEMO, demo=demo, ...))
"""

from typing import TypedDict

from agent_core.domain.sources import SOURCES
from agent_core.workspace import Report, Workspace

FORM_META = "agent-core/form"


class Binding(TypedDict):
    dataset: str
    key: str
    columns: dict[str, str]


def binding(dataset: str, key: str, **columns: str) -> Binding:
    """Map tool arguments to a dataset's columns. ``key`` names the row argument."""
    return {"dataset": dataset, "key": key, "columns": columns}


def edit_row(ws: Workspace, form: Binding, **values: str) -> str:
    """Write ``values`` into the bound row and describe what changed."""
    dataset, columns = form["dataset"], form["columns"]
    target = values.pop(form["key"])
    # The first edit copies the default table onto the workspace.
    if dataset not in ws.reports:
        ws.reports[dataset] = Report.model_validate(
            SOURCES["Records"][dataset].model_dump()
        )
    report = ws.reports[dataset]
    key_column = report.columns.index(columns[form["key"]])
    row = next((r for r in report.rows if r[key_column] == target), None)
    if row is None:
        raise ValueError("Unknown record")
    changes = []
    for argument, value in values.items():
        position = report.columns.index(columns[argument])
        if row[position] != value:
            changes.append(f"{columns[argument]} {row[position]} → {value}")
            row[position] = value
    if not changes:
        raise ValueError("Choose at least one different value.")
    return f"{dataset} · {target} · " + ", ".join(changes)
