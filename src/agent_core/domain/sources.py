"""Named data for data-bound blocks.

A block with a ``dataset`` binds to ``SOURCES[block.component][block.dataset]``.
The console validates the name against this registry, lists the names in the
snapshot so the gallery and the agent can offer them, and dumps the model into
the page's A2UI data model. Adding a data-bound block type means adding one
entry here and one renderer in ``agent-web/src/catalog/``.
"""

from collections.abc import Mapping

from pydantic import BaseModel

from agent_core.domain.bets import LEDGERS
from agent_core.domain.datasets import REPORTS
from agent_core.domain.flows import FLOWS
from agent_core.domain.ladder import LADDERS

SOURCES: dict[str, Mapping[str, BaseModel]] = {
    "Records": REPORTS,
    "Bets": LEDGERS,
    "Flow": FLOWS,
    "Ladder": LADDERS,
}
