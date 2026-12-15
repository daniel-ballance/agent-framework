"""Translate filters saved against the registry tables before MCP discovery.

registry_v1.json holds only historical cell values from 014a086. It is frozen
migration input. Never add new registrations here. The current rows, including
whether a tool still exists, always come from FastMCP.
"""

from functools import cache
from importlib.resources import files
from typing import TYPE_CHECKING

from pydantic import BaseModel

if TYPE_CHECKING:
    from agent_core.automations import Rule

REGISTRY = "MCP Tool Registry"
LEVELS = "Tools by Level"


class OldRegistry(BaseModel):
    # Old row key -> (comma-separated tool names, contract)
    groups: dict[str, tuple[str, str]]
    # Old "What it does" -> stable tool name
    descriptions: dict[str, str]


@cache
def old_registry() -> OldRegistry:
    return OldRegistry.model_validate_json(
        files("agent_core.domain").joinpath("registry_v1.json").read_bytes()
    )


def expand_keys(keys: list[str]) -> list[str]:
    """A report of a whole group already covered each of its tools."""
    groups = old_registry().groups
    return [tool for key in keys for tool in groups.get(key, (key, ""))[0].split(", ")]


def group_count(keys: list[str]) -> int:
    """Count each original group once, even if several tools still match."""
    matched = set(keys)
    return sum(
        not matched.isdisjoint(names.split(", "))
        for names, _ in old_registry().groups.values()
    )


def historical_cells(dataset: str, column: str) -> dict[str, list[str]]:
    """Map obsolete cells to the keys they represented, in their old order."""
    if dataset == LEVELS and column == "What it does":
        return {text: [name] for text, name in old_registry().descriptions.items()}
    if dataset != REGISTRY or column not in {"Group", "Tools", "Contract"}:
        return {}
    cells = {}
    for label, (names, contract) in old_registry().groups.items():
        fields = {"Group": label, "Tools": names, "Contract": contract}
        cells[fields[column]] = names.split(", ")
    return cells


def resolve_names(dataset: str, rule: Rule, *, saved_v1: bool) -> list[str]:
    """Recognize old labels, descriptions and lists without freezing new predicates."""
    cells = historical_cells(dataset, rule.column)
    if not cells:
        return []
    values = rule.value if isinstance(rule.value, list) else [rule.value]
    if rule.op == "starts_with":
        # A new prefix such as "A" follows Application. An old "A" meant
        # Author and Automations. Only translate prefixes on old documents.
        if not saved_v1:
            return []
    elif rule.column == "Tools" and not any(", " in v for v in values):
        # Most individual tool names are already current keys. The original
        # Navigate row was the one singleton, so its exclusion still matters.
        if not (saved_v1 and rule.op == "not_equals" and values[0] in cells):
            return []
    elif not all(value in cells for value in values):
        return []
    return [name for text, keys in cells.items() if rule.holds(text) for name in keys]
