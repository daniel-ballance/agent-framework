"""Turn the open page into an A2UI 1.0 surface, and wrap it in a snapshot.

``project`` is the only place a block definition meets data. It gives each
block a component id and binds it to a path in the surface's data model:

``/stack``    the collection under the page filter (unpinned collection blocks)
``/scopeN``   the collection under block N's own filter (pinned blocks)
``/dataN``    the named dataset block N asked for, or the automations

The client renders the message with components it registered itself under
``CATALOG``. ``Snapshot`` is the response to workspace tools, delivered as
MCP structured content and every agent run ends with it as AG-UI state.
"""

from datetime import UTC, datetime
from typing import Any, Literal
from uuid import uuid4

from a2ui.core.schema.v1_0 import (
    ROOT_ID,
    CreateSurface,
    CreateSurfaceMessage,
    CreateSurfaceMetadata,
)
from pydantic import BaseModel, ConfigDict, Field, field_serializer
from pydantic.alias_generators import to_camel

from agent_core.applications import DELEGATED, Panel, active_application
from agent_core.automation_log import Runs, Status
from agent_core.automations import Automation, matching, table
from agent_core.catalog import CATALOG, ROOT
from agent_core.definitions import PRIMITIVES, Block, Group, PageContext, Primitive
from agent_core.domain.incidents import Desk
from agent_core.domain.pages import BLOCKS, BUILT_INS, EXAMPLES, HOME, SECTIONS, Section
from agent_core.domain.registry_v1 import REGISTRY
from agent_core.domain.sources import SOURCES
from agent_core.domain.stack import LAYERS, stack_model, visible
from agent_core.domain.starters import STARTERS
from agent_core.domain.study import Phase
from agent_core.domain.trials import Experiment
from agent_core.levels import Autonomy, Level, Starter, autonomy
from agent_core.workspace import CURRENT_ACTOR, CURRENT_TAB, Activity, Workspace


def bound(block: Block, state: Workspace) -> dict[str, Any]:
    """The data a data-bound block shows."""
    dataset = block.dataset or ""
    if block.component != "Records":
        return SOURCES[block.component][dataset].model_dump()
    # An edited copy on the workspace wins. Otherwise the source is read now,
    # which is where a mapping backed by another system gets asked for rows.
    report = table(dataset, state.reports)
    # A revision marks the table as live, which lets the client offer row
    # actions. Preview cards have no page, so they stay read-only.
    revision = state.revision if state.group else None
    return {**report.model_dump(), "dataset": dataset, "revision": revision}


class Watch(BaseModel):
    """One automation as the Automations block shows it."""

    # The whole definition, so a control can save it back with one field changed.
    automation: Automation
    summary: str
    # Keys of the rows that match right now.
    matching: list[str]
    status: Status | None


def automation_summary(state: Workspace, automation: Automation) -> str:
    grouped = (
        automation.title in state.registry_upgrades
        and automation.condition.dataset == REGISTRY
    )
    return automation.words(grouped=grouped)


def watches(state: Workspace, runs: Runs | None) -> dict[str, Any]:
    """Every automation with its live match and its last run."""
    status = runs.status if runs else {}
    listed = [
        Watch(
            automation=automation,
            summary=automation_summary(state, automation),
            matching=[row[0] for row in matching(automation.condition, state.reports)],
            status=status.get(title),
        ).model_dump(mode="json")
        for title, automation in state.automations.items()
    ]
    # As with Records, a revision marks the block as live and offers its actions.
    return {"automations": listed, "revision": state.revision if state.group else None}


def append_primitive(
    item: Block | Primitive,
    key: str,
    nodes: list[dict[str, Any]],
    values: dict[str, Any],
) -> str:
    """Flatten the portable tree. IDs, bindings and events are server-owned."""
    name = item.component
    node: dict[str, Any] = {"id": key, "component": name}
    nodes.append(node)
    text = item.text.strip()
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    children = [
        append_primitive(child, f"{key}_{i}", nodes, values)
        for i, child in enumerate(item.children or ())
    ]

    def label(suffix: str, content: str) -> str:
        child_id = f"{key}_{suffix}"
        nodes.append({"id": child_id, "component": "Text", "text": content})
        return child_id

    if name in {"Row", "Column", "List", "Card", "Modal", "Tabs"}:
        if not children:
            children.append(label("empty", "Add content in Settings"))
        if name == "Tabs":
            node["tabs"] = [
                {
                    "title": lines[i] if i < len(lines) else f"Tab {i + 1}",
                    "child": child,
                }
                for i, child in enumerate(children)
            ]
        elif name in {"Card", "Modal"}:
            body = children[0]
            if len(children) > 1:
                body = f"{key}_body"
                nodes.append({"id": body, "component": "Column", "children": children})
            if name == "Card":
                node["child"] = body
            else:
                title = text or "Details"
                trigger = f"{key}_trigger"
                nodes.append(
                    {
                        "id": trigger,
                        "component": "Button",
                        "child": label("title", title),
                        "action": {"event": {"name": "openDialog"}},
                    }
                )
                node.update(
                    {
                        "trigger": trigger,
                        "content": body,
                        "@accessibility": {"label": title},
                    }
                )
        else:
            node["children"] = children
    elif name == "Text":
        node["text"] = item.text or "Text"
    elif name == "Icon":
        # A local path works without downloading the Material Icons font.
        node["name"] = {
            "svgPath": "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20"
            "M11 7h2v2h-2zM11 11h2v6h-2z"
        }
    elif name == "Button":
        node.update(
            child=label("label", "Reset inputs"),
            action={"event": {"name": "resetInputs"}},
        )
    elif name != "Divider":
        bind_input(node, text, lines, values)
    return key


def bind_input(
    node: dict[str, Any], text: str, lines: list[str], values: dict[str, Any]
) -> None:
    key, name = node["id"], node["component"]
    node["value"] = {"@path": f"/inputs/{key}"}
    node["label"] = text or name
    values[key] = ""
    if name == "CheckBox":
        values[key] = False
    elif name == "Slider":
        node["max"] = 100
        values[key] = 0
    elif name == "DateTimeInput":
        node.update(enableDate=True, enableTime=True)
    elif name == "ChoicePicker":
        values[key] = []
        node["label"] = lines[0] if lines else "Choose one"
        node["options"] = [
            {"label": option, "value": str(i)}
            for i, option in enumerate(lines[1:] or ["Yes", "No"])
        ]


def project(
    layout: str,
    blocks: list[Block],
    state: Workspace,
    runs: Runs | None = None,
    panel: Panel | None = None,
) -> CreateSurfaceMessage:
    data: dict[str, Any] = {}
    if any(
        block.component not in BLOCKS and block.component not in PRIMITIVES
        for block in blocks
    ):
        data["stack"] = stack_model(state.layer, state.selected)
    components: list[dict[str, Any]] = []
    inputs: dict[str, Any] = {}
    for index, block in enumerate(blocks):
        if block.component in PRIMITIVES:
            append_primitive(block, f"b{index}", components, inputs)
            continue
        path = "stack"
        if application := BLOCKS.get(block.component):
            path = f"data{index}"
            # Only the caller-authorized panel may supply live application data.
            # Detached previews and redacted agent reads have no panel.
            if application.project:
                data[path] = application.project(state, block)
            elif panel is not None and application.key == panel.key:
                data[path] = panel.data
            else:
                data[path] = {"available": False}
        elif block.component == "Automations":
            path = f"data{index}"
            data[path] = watches(state, runs)
        elif block.dataset is not None:
            path = f"data{index}"
            data[path] = bound(block, state)
        elif block.layer is not None and state.group is not None:
            path = f"scope{index}"
            data[path] = stack_model(state.scope(index), state.selected)
        components.append(
            {
                "id": f"b{index}",
                "component": block.component,
                "notify": block.notify,
                "text": block.text,
                "data": {"@path": f"/{path}"},
                **({"scope": index} if path.startswith("scope") else {}),
            }
        )
    if inputs:
        data["inputs"] = inputs
    root = {
        "id": ROOT_ID,
        "component": ROOT.name,
        "children": [f"b{i}" for i in range(len(blocks))],
    }
    return CreateSurfaceMessage(
        createSurface=CreateSurface(
            surfaceId=str(uuid4()),
            metadata=CreateSurfaceMetadata.model_validate(
                {"extensions": {"fieldwork": {"layout": layout}}}
            ),
            catalogId=CATALOG.id,
            components=[root, *components],
            dataModel=data,
        )
    )


class SurfacePayload(BaseModel):
    """camelCase on the wire; the A2UI message serialized by its own aliases."""

    model_config = ConfigDict(
        alias_generator=to_camel, validate_by_name=True, serialize_by_alias=True
    )

    @field_serializer("surface", when_used="unless-none", check_fields=False)
    def serialize_surface(self, value: CreateSurfaceMessage) -> dict[str, Any]:
        return value.model_dump(mode="json", by_alias=True, exclude_none=True)


class Preview(SurfacePayload):
    """One block rendered for a conversation. It never touches the workspace."""

    kind: Literal["inline"] = "inline"
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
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
        state.desk = source.desk
        state.automations = source.automations
    return Preview(
        block=block,
        selected=selected,
        surface=project(f"inline-{block.component}", [block], state),
    )


class VisibleActivity(Activity):
    elsewhere: bool


class Snapshot(SurfacePayload):
    """Everything the client needs to draw the console at one revision."""

    revision: int
    # How much the agent may do here. agent_enabled is level > 0.
    level: Autonomy
    agent_enabled: bool
    agent_label: str | None
    # Requests to suggest in an empty conversation: the ones this level can honour.
    starters: list[Starter]
    # Navigation: every workbench title, the built-in ones with their pages,
    # how the rail groups them, and the editable ones a block can be sent to.
    home: str
    groups: list[str]
    built_ins: dict[str, list[str]]
    sections: list[Section]
    destinations: dict[str, list[str]]
    archived: list[str]
    # Vocabulary the client offers in edit mode instead of hard-coding it.
    sources: dict[str, list[str]]
    layers: list[str]
    # The open page.
    group: Group | None
    page: int
    locked: bool
    page_context: PageContext | None
    surface: CreateSurfaceMessage | None
    study: Phase | None = None
    experiment: Experiment | None = None
    implementation: dict[str, Any] | None = None
    behaviour: dict[str, Any] | None = None
    investigation: dict[str, Any] | None = None
    application: Panel | None = None
    examples: list[dict[str, str]] = []
    desk: Desk | None = None
    pending_checks: list[Watch] = []
    ongoing_id: str
    recent: list[VisibleActivity]
    # Moves when a check or a run changes an Automations block. The revision
    # does not, so the client redraws on either (agent_core.automation_log).
    automations_version: int


def snapshot(
    state: Workspace,
    level: Level | bool,
    label: str | None = None,
    runs: Runs | None = None,
    local_lab: bool = False,
    study: bool = False,
) -> Snapshot:
    """Describe the console at this revision. A bare bool means "all or nothing"."""
    if isinstance(level, bool):
        level = Level.AGENT if level else Level.HUMAN
    group = state.group
    app = active_application(state)
    panel = app.scope(state, level).panel if app else None
    # A tour agent navigating here must not copy role-specific data into public chat.
    if panel and panel.private_chat and CURRENT_ACTOR.get() == "agent":
        target = DELEGATED.get()
        if not target or (target.key, target.role) != (panel.key, panel.role):
            panel = None
    return Snapshot(
        study=(state.study.phase if state.study else "ready") if study else None,
        revision=state.revision,
        level=autonomy(level),
        agent_enabled=level > Level.HUMAN,
        agent_label="Local guide"
        if app and app.guide and level > Level.HUMAN
        else "Local demo"
        if local_lab and app and level > Level.HUMAN
        else label,
        starters=[starter for starter in STARTERS if starter.needs <= level],
        home=HOME,
        groups=[*BUILT_INS, *state.saved],
        built_ins={
            name: [page.title for page in definition.pages]
            for name, definition in BUILT_INS.items()
        },
        sections=SECTIONS,
        destinations={
            name: [page.title for page in saved.pages]
            for name, saved in state.saved.items()
        },
        archived=list(state.archived),
        sources={component: list(names) for component, names in SOURCES.items()},
        layers=list(LAYERS),
        group=group,
        page=state.page,
        locked=state.active in BUILT_INS,
        page_context=state.page_context,
        # A new, independently replayable surface with a stable layout key.
        surface=project(
            f"page-{state.surface_revision}",
            group.pages[state.page].blocks,
            state,
            runs,
            panel,
        )
        if group is not None
        else None,
        desk=state.desk if state.in_lab else None,
        application=panel,
        examples=[a.introduction() for a in EXAMPLES],
        pending_checks=[
            Watch(
                automation=a,
                summary=automation_summary(state, a),
                matching=[],
                status=None,
            )
            for a in state.automations.values()
            if a.awaiting_approval
        ],
        ongoing_id=panel.thread_id()
        if panel and panel.private_chat
        else state.ongoing_id,
        recent=[
            VisibleActivity(
                seq=e.seq,
                at=e.at,
                actor=e.actor,
                text=e.text,
                elsewhere=e.tab != CURRENT_TAB.get(),
            )
            for e in state.recent
        ],
        automations_version=runs.version if runs else 0,
    )
