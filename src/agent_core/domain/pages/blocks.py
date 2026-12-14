"""Short constructors for writing built-in pages."""

from agent_core.definitions import Block, Group, Page
from agent_core.domain.prose import prose


def note(*parts: str) -> Block:
    """A Note from wrapped prose, with code excerpts passed through untouched."""
    text = "\n\n".join(
        part if part.startswith(("```", "See `")) else prose(part) for part in parts
    )
    return Block(component="Note", text=text)


def bet(title: str) -> Block:
    return Block(component="Bets", dataset=title)


def flow(title: str) -> Block:
    return Block(component="Flow", dataset=title)


def ladder(name: str) -> Block:
    return Block(component="Ladder", dataset=name)


def automations() -> Block:
    return Block(component="Automations")


def records(dataset: str) -> Block:
    return Block(component="Records", dataset=dataset)


def page(title: str, *blocks: Block) -> Page:
    return Page(title=title, blocks=[*blocks])


def workbench(title: str, *pages: Page) -> Group:
    return Group(title=title, pages=[*pages])
