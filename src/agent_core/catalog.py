"""Read the React renderer's A2UI export. Refresh it with make export-catalog."""

import json
from importlib.resources import files
from typing import Literal

from a2ui.core.catalog import Catalog, CatalogApi, ComponentApi
from a2ui.core.schema.v1_0 import PROTOCOL_VERSION, CatalogDefinition
from pydantic import BaseModel, Field


def read_catalog(source: str) -> tuple[CatalogApi, ComponentApi]:
    """The workbench layout is the single root-only component in this catalog."""
    document = json.loads(source)
    definition = CatalogDefinition.model_validate(document)
    if definition.protocol_version != PROTOCOL_VERSION:
        raise ValueError(f"Expected an A2UI {PROTOCOL_VERSION} catalog")
    catalog = Catalog.from_json(document)
    roots = [c for c in catalog.components.values() if c.allowed_parents == ["Surface"]]
    if len(roots) != 1:
        raise ValueError("Register one root layout in the React catalog")
    root = roots[0]
    children = root.allowed_children
    if (
        children is None
        or not children
        or set(children) != catalog.components.keys() - {root.name}
        or len(children) != len(set(children))
    ):
        raise ValueError(f"{root.name} must allow exactly the registered blocks")
    return catalog, root


CATALOG, ROOT = read_catalog(files("agent_core").joinpath("catalog.json").read_text())


class Interactions(BaseModel):
    """The Fieldwork extension to a renderer descriptor."""

    primitive: bool = False
    description: str
    actions: dict[str, str]
    queue_filter: bool = Field(default=False, alias="queueFilter")
    # The block settings this component takes. A dataset comes from ``SOURCES``.
    settings: frozenset[Literal["children", "text", "layer", "notify"]] = frozenset()
    # What the renderer holds before a tool saves it, and what each value means.
    state: dict[str, str] = {}


def interactions(component: str) -> Interactions:
    metadata = CATALOG.components[component].metadata or {}
    return Interactions.model_validate(metadata["extensions"]["fieldwork"])
