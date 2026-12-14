"""Project the active page into a self-contained A2UI 1.0 surface."""

from typing import Any, Literal

from a2ui.core.schema.v1_0 import CreateSurface, CreateSurfaceMessage
from pydantic import BaseModel, ConfigDict, field_serializer
from pydantic.alias_generators import to_camel

from agent_core.catalog import REPORTS, SECTIONS
from agent_core.workbench import (
    BUILT_INS,
    Activity,
    Block,
    Group,
    Layer,
    PageContext,
    Workspace,
)

CATALOG = "urn:agent-core:console:v1"
# Technologies actually used in this repository, grouped by architectural layer.
TECHNOLOGIES = [
    {"name": name, "layer": layer, "role": role, "stage": stage}
    for name, layer, role, stage in [
        ("FastMCP", "Protocols", "Shared MCP tool server", "Runtime"),
        ("A2UI 1.0", "Protocols", "Declarative UI surfaces", "Runtime"),
        ("AG-UI", "Protocols", "SSE chat & state stream", "Runtime"),
        ("Pydantic AI", "Python", "Agent & capabilities", "Runtime"),
        ("FastAPI", "Python", "ASGI HTTP & lifespan", "Runtime"),
        ("SQLite", "Python", "Revisioned state store", "Runtime"),
        ("Pydantic Evals", "Python", "Tool parity & pytest", "Tooling"),
        ("React 19", "Web", "Custom catalog & editor", "Runtime"),
        ("Web Platform", "Web", "Dialog, @container, ARIA", "Runtime"),
        ("Vite & Oxc", "Web", "Proxy, Vitest & checks", "Tooling"),
    ]
]


def visible(layer: Layer) -> list[dict[str, str]]:
    return [row for row in TECHNOLOGIES if layer in ("All", row["layer"])]


def stack_model(layer: Layer, selected: str | None) -> dict[str, Any]:
    rows = visible(layer)
    return {
        "rows": rows,
        "runtime": sum(row["stage"] == "Runtime" for row in rows),
        "selected": selected,
        "layer": layer,
        "counts": {
            name: sum(row["layer"] == name for row in TECHNOLOGIES)
            for name in ("Protocols", "Python", "Web")
        },
    }


def project(
    surface_id: str, blocks: list[Block], state: Workspace
) -> CreateSurfaceMessage:
    data = {"stack": stack_model(state.layer, state.selected)}
    components: list[dict[str, Any]] = []
    for index, block in enumerate(blocks):
        key = "stack"
        if block.dataset is not None:
            key = f"records{index}"
            report = state.reports.get(block.dataset, REPORTS[block.dataset])
            data[key] = {
                **report.model_dump(),
                "dataset": block.dataset,
                "revision": state.revision if state.group else None,
            }
        elif block.layer is not None and state.group is not None:
            key = f"scope{index}"
            data[key] = stack_model(state.scope(index), state.selected)
        components.append(
            {
                "id": f"b{index}",
                "component": block.component,
                "notify": block.notify,
                "text": block.text,
                "data": {"@path": f"/{key}"},
                **({"scope": index} if key.startswith("scope") else {}),
            }
        )
    root = {
        "id": "root",
        "component": "Column",
        "children": [b["id"] for b in components],
    }
    return CreateSurfaceMessage(
        createSurface=CreateSurface(
            surfaceId=surface_id,
            catalogId=CATALOG,
            components=[root, *components],
            dataModel=data,
        )
    )


class SurfacePayload(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, validate_by_name=True, serialize_by_alias=True
    )

    @field_serializer("surface", when_used="unless-none", check_fields=False)
    def serialize_surface(self, value: CreateSurfaceMessage) -> dict[str, Any]:
        return value.model_dump(mode="json", by_alias=True, exclude_none=True)


class Preview(SurfacePayload):
    kind: Literal["inline"] = "inline"
    block: Block
    selected: str | None
    surface: CreateSurfaceMessage


def preview(
    block: Block, selected: str | None, source: Workspace | None = None
) -> Preview:
    layer = block.layer or "All"
    if selected is not None and not any(r["name"] == selected for r in visible(layer)):
        raise ValueError("Technology is not visible")
    state = Workspace(active=None, layer=layer, selected=selected)
    if source is not None:
        state.reports = source.reports
    return Preview(
        block=block,
        selected=selected,
        surface=project(f"inline-{block.component}", [block], state),
    )


class Snapshot(SurfacePayload):
    """The result shared by MCP structured content and AG-UI state events."""

    revision: int
    agent_enabled: bool
    agent_label: str | None
    groups: list[str]
    built_ins: dict[str, list[str]]
    sections: dict[str, list[str]]
    datasets: list[str]
    ongoing_id: str
    archived: list[str]
    page_context: PageContext | None
    destinations: dict[str, list[str]]
    locked: bool
    group: Group | None
    page: int
    recent: list[Activity]
    surface: CreateSurfaceMessage | None


def snapshot(state: Workspace, enabled: bool, label: str | None = None) -> Snapshot:
    group = state.group
    return Snapshot(
        revision=state.revision,
        agent_enabled=enabled,
        agent_label=label,
        groups=[*BUILT_INS, *state.saved],
        built_ins={
            name: [page.title for page in definition.pages]
            for name, definition in BUILT_INS.items()
        },
        sections=SECTIONS,
        datasets=list(REPORTS),
        ongoing_id=state.ongoing_id,
        archived=list(state.archived),
        page_context=state.page_context,
        destinations={
            name: [page.title for page in saved.pages]
            for name, saved in state.saved.items()
        },
        locked=state.active in BUILT_INS,
        group=group,
        page=state.page,
        recent=state.recent,
        surface=project(
            f"page-{state.surface_revision}", group.pages[state.page].blocks, state
        )
        if group is not None
        else None,
    )
