"""Protocol checks run on serialized output against the React catalog."""

import asyncio
import json
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import pytest
from a2ui.core.catalog import (
    get_agent_to_renderer_schema_map,
    get_common_types_schema_map,
)
from a2ui.core.exceptions import A2uiError
from a2ui.core.processing import MessageProcessor, MessageProcessorOptions
from a2ui.core.schema import ProtocolVersion
from a2ui.core.schema.v1_0 import PROTOCOL_VERSION, ROOT_ID, DataBinding
from a2ui.core.validation import STRICT_VALIDATION, SchemaValidator
from fastmcp import Client
from fastmcp.exceptions import ToolError
from jsonschema import Draft202012Validator
from referencing import Registry
from referencing.jsonschema import DRAFT202012

from agent_core.catalog import CATALOG, ROOT, interactions
from agent_core.definitions import Block, unused_settings
from agent_core.domain.datasets import REPORTS
from agent_core.domain.pages import BUILT_INS
from agent_core.domain.sources import SOURCES
from agent_core.surface import preview, snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store, Workspace


def wire_validator() -> Any:
    """Resolve the SDK's relative schema references entirely offline."""
    messages = get_agent_to_renderer_schema_map(ProtocolVersion.V1_0)
    common = get_common_types_schema_map(ProtocolVersion.V1_0)
    # Bind the schema's catalog.json slot locally. The wire catalogId stays intact.
    slot = urljoin(messages["$id"], "catalog.json")
    catalog = {**CATALOG.to_json(), "$id": slot}
    registry = Registry().with_resources(
        [
            (common["$id"], DRAFT202012.create_resource(common)),
            (slot, DRAFT202012.create_resource(catalog)),
        ]
    )
    return SchemaValidator(messages, registry=registry)


WIRE = wire_validator()


def check_surface(message: dict[str, Any], blocks: list[Block]) -> None:
    processor = MessageProcessor(
        [CATALOG], options=MessageProcessorOptions(validation_config=STRICT_VALIDATION)
    )
    try:
        processor.process_messages(message)
        # The processor checks graph integrity. The schema also closes the
        # component envelope against properties absent from the catalog.
        for error in WIRE.iter_errors(message):
            detail = (error.context or [error])[0]
            raise ValueError(f"{detail.json_path}: {detail.message}")
        assert message["version"] == PROTOCOL_VERSION
        create = message["createSurface"]
        assert create["catalogId"] == CATALOG.id
        surface = processor.model.get_surface(create["surfaceId"])
        assert surface is not None
        nodes = {node["id"]: node for node in create["components"]}
        assert nodes[ROOT_ID]["component"] == ROOT.name
        children = nodes[ROOT_ID]["children"]
        for child, block in zip(children, blocks, strict=True):
            node = nodes[child]
            assert node["component"] == block.component
            if interactions(block.component).primitive:
                continue
            # DynamicValue also allows literals. Fieldwork promises a live binding.
            binding = DataBinding.model_validate(node["data"], by_name=False)
            assert surface.data_model.get(binding.path) is not None, binding.path
    finally:
        processor.dispose()


def test_every_page_and_preview_uses_the_renderer_catalog() -> None:
    for name, group in BUILT_INS.items():
        for index, page in enumerate(group.pages):
            state = Workspace(active=name, page=index)
            wire = json.loads(snapshot(state, False).model_dump_json())
            check_surface(wire["surface"], page.blocks)

    assert ROOT.allowed_children is not None
    for name in ROOT.allowed_children:
        dataset = next(iter(SOURCES[name])) if name in SOURCES else None
        block = Block(component=name, dataset=dataset)
        card = json.loads(preview(block, None).model_dump_json())
        check_surface(card["surface"], [block])

    rows = REPORTS["A2UI Catalog"].rows
    assert [row[0] for row in rows] == list(CATALOG.components)


def test_mcp_authoring_schemas_and_validation(tmp_path: Path) -> None:
    async def exercise() -> None:
        async with Client(create_server(Store(tmp_path / "db"), False)) as client:
            tools = {tool.name: tool.input_schema for tool in await client.list_tools()}
            # Validate complete arguments so a detached definition cannot pass
            # and an unresolved reference cannot silently remove the constraint.
            for name in ("save_group", "render_inline", "add_component"):
                validator = Draft202012Validator(tools[name])
                assert ROOT.allowed_children is not None
                for component in [*ROOT.allowed_children, ROOT.name, "Unregistered"]:
                    child = {"component": component}
                    page = {"title": "Page", "blocks": [child]}
                    args = {
                        "save_group": {
                            "revision": 0,
                            "group": {"title": "Example", "pages": [page]},
                        },
                        "render_inline": {"block": child},
                        "add_component": {"revision": 0, "block": child},
                    }
                    assert validator.is_valid(args[name]) == (
                        component in ROOT.allowed_children
                    ), (name, component)
            for name in (ROOT.name, "Unregistered"):
                with pytest.raises(ToolError, match="registered workbench block"):
                    await client.call_tool(
                        "render_inline", {"block": {"component": name}}
                    )

            block = Block(component="Layers", layer="Web", notify="wake")
            group = {
                "title": "Pinned",
                "pages": [{"title": "Stack", "blocks": [block.model_dump()]}],
            }
            result = await client.call_tool(
                "save_group", {"revision": 0, "group": group}
            )
            assert result.structured_content is not None
            check_surface(result.structured_content["surface"], [block])

    asyncio.run(exercise())


@pytest.mark.parametrize(
    ("field", "value"),
    [("component", "Unknown"), ("@catalogId", "unknown"), ("notify", "unrecognized")],
)
def test_strict_processor_rejects_invalid_components(field: str, value: str) -> None:
    block = Block(component="Note")
    message = json.loads(preview(block, None).model_dump_json())["surface"]
    message["createSurface"]["components"][1][field] = value
    with pytest.raises(A2uiError):
        check_surface(message, [block])


def test_unresolved_binding_fails_even_when_the_envelope_is_valid() -> None:
    block = Block(component="Summary")
    message = json.loads(preview(block, None).model_dump_json())["surface"]
    message["createSurface"]["components"][1]["data"] = {"@path": "/absent"}
    with pytest.raises(AssertionError, match="/absent"):
        check_surface(message, [block])


def test_wire_schema_rejects_undeclared_component_properties() -> None:
    block = Block(component="Note")
    message = json.loads(preview(block, None).model_dump_json())["surface"]
    message["createSurface"]["components"][1]["undeclared"] = True
    with pytest.raises(ValueError, match="undeclared"):
        check_surface(message, [block])


def test_each_snapshot_can_be_replayed_in_one_renderer() -> None:
    state = Workspace(page=1)
    card = Block(component="StackTable")
    wire = [
        item.model_dump(mode="json")["surface"]
        for item in (
            snapshot(state, False),
            snapshot(state, False),
            preview(card, None),
            preview(card, None),
        )
    ]
    processor = MessageProcessor(
        [CATALOG], options=MessageProcessorOptions(validation_config=STRICT_VALIDATION)
    )
    try:
        for message in wire:
            processor.process_messages(message)
        with pytest.raises(A2uiError, match="already exists"):
            processor.process_messages(wire[0])
    finally:
        processor.dispose()


@pytest.mark.parametrize("page", ["Access review", "Procurement"])
def test_private_binding_is_scoped_and_not_copied_to_previews(page: str) -> None:
    from agent_core.workspace import CURRENT_ACTOR

    state = Workspace(active=page)
    person = snapshot(state, True)
    assert person.application is not None and person.surface is not None
    panel = person.application
    data = person.surface.create_surface.data_model
    assert data is not None and data["data0"] == panel.data and panel.data
    assert person.group is not None
    block = person.group.pages[0].blocks[0]
    card = preview(block, None, state)
    assert card.surface.create_surface.data_model == {"data0": {"available": False}}
    if panel.private_chat:
        with CURRENT_ACTOR.set("agent"):
            redacted = snapshot(state, True)
        assert redacted.application is None and redacted.surface is not None
        assert redacted.surface.create_surface.data_model == {
            "data0": {"available": False}
        }


def test_a_block_takes_only_the_settings_its_catalog_entry_declares() -> None:
    from pydantic import ValidationError

    from agent_core.workspace import Workspace

    Block(component="StackTable", layer="Python", notify="wake")
    Block(component="Note", text="Hello")
    dataset = next(iter(SOURCES["Records"]))
    Block(component="Records", dataset=dataset, notify="wake")
    refused: list[dict[str, Any]] = [
        {"component": "Note", "layer": "Python"},
        {"component": "Summary", "notify": "wake"},
        {"component": "Incidents", "layer": "Web"},
        {"component": "Records", "dataset": dataset, "text": "Hidden"},
    ]
    for block in refused:
        with pytest.raises(ValidationError, match="does not take"):
            Block.model_validate(block)
    # Every component is covered: a default is always accepted and the React
    # entry alone decides the rest. Nothing in Python lists component names.
    for name in ROOT.allowed_children or ():
        declared = interactions(name).settings
        assert declared | set(unused_settings(name)) == {
            "layer",
            "notify",
            "text",
            "children",
        }
    # A stored workbench keeps a block whose stray setting is no longer offered.
    stored = {
        "title": "Older bench",
        "pages": [{"title": "Queue", "blocks": [refused[2], refused[1]]}],
    }
    loaded = Workspace.model_validate({"saved": {"Older bench": stored}})
    assert loaded.saved["Older bench"].pages[0].blocks == [
        Block(component="Incidents"),
        Block(component="Summary"),
    ]


def test_nested_primitive_ids_bindings_and_rejected_references() -> None:
    block = Block.model_validate(
        {
            "component": "Card",
            "children": [
                {
                    "component": "Row",
                    "children": [
                        {"component": "TextField", "text": "Project"},
                        {"component": "CheckBox", "text": "Ready"},
                    ],
                },
                {
                    "component": "Modal",
                    "text": "Details",
                    "children": [{"component": "Text", "text": "Draft only"}],
                },
            ],
        }
    )
    message = json.loads(preview(block, None).model_dump_json())["surface"]
    check_surface(message, [block])
    create = message["createSurface"]
    assert create["dataModel"] == {"inputs": {"b0_0_0": "", "b0_0_1": False}}
    nodes = {node["id"]: node for node in create["components"]}
    assert nodes["b0_0_0"]["value"] == {"@path": "/inputs/b0_0_0"}
    assert nodes[nodes["b0_1"]["trigger"]]["component"] == "Button"
    nodes["b0_0"]["children"].append("missing")
    with pytest.raises(A2uiError):
        check_surface(message, [block])
