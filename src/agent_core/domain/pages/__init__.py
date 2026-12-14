"""The built-in workbenches and how the navigation rail groups them.

Each section module defines a few ``Group`` objects with the helpers in
``blocks``. Built-ins are ordinary workbench definitions: the same format a
person saves or exports, only locked. The first workbench in the first section
is ``HOME``, the page a new workspace opens on.
"""

from typing import Literal

from pydantic import BaseModel

from agent_core.definitions import Group
from agent_core.domain.pages import backend, interaction, protocols, start, web
from agent_core.domain.pages.access import ACCESS_REVIEW
from agent_core.domain.pages.procurement import BEHAVIOUR, PROCUREMENT
from agent_core.domain.scenarios import applications

# Keys the client maps to icons (agent-web/src/Navigation.tsx).
Icon = Literal["compass", "pointer", "cable", "cpu", "monitor", "flask", "wrench"]


class Section(BaseModel):
    title: str
    icon: Icon
    groups: list[str]


def section(title: str, icon: Icon, *groups: Group) -> tuple[Section, list[Group]]:
    return Section(title=title, icon=icon, groups=[g.title for g in groups]), [*groups]


APPLICATIONS = applications(start.INCIDENT_LAB, ACCESS_REVIEW, PROCUREMENT)
BLOCKS = {app.component: app for app in APPLICATIONS if app.component is not None}
EXAMPLES = [app for app in reversed(APPLICATIONS) if app.label]

_SECTIONS = [
    section(
        "Start Here",
        "compass",
        start.THE_BETS,
        *(app.group for app in EXAMPLES),
        BEHAVIOUR,
        start.FOUR_LEVELS,
        start.BUILD_ON_THIS,
    ),
    section(
        "Interaction",
        "pointer",
        interaction.WORKBENCH_OVER_CHAT,
        interaction.LIVE_FORMS,
        interaction.AUTOMATIONS,
    ),
    section("Protocols", "cable", protocols.MCP, protocols.A2UI, protocols.AG_UI),
    section("Backend", "cpu", backend.PYTHON, backend.SQLITE, backend.HTTP),
    section("Web & Proof", "monitor", web.STATE, web.PLATFORM, web.TESTING),
]

SECTIONS: list[Section] = [entry for entry, _ in _SECTIONS]
BUILT_INS: dict[str, Group] = {
    group.title: group for _, groups in _SECTIONS for group in groups
}
HOME = start.THE_BETS.title
