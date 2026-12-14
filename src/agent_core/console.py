"""What every tool module is handed: the store, and how to answer.

Tools do not build responses themselves. A read returns ``console.read()``; a
change returns ``console.change(revision, apply)``. Both produce the same
``Snapshot``, so the browser and the agent always receive the full current
state after anything they do.
"""

from collections.abc import Callable
from dataclasses import dataclass

from agent_core.levels import Level
from agent_core.surface import Snapshot, snapshot
from agent_core.workspace import Store, Workspace


@dataclass(frozen=True)
class Console:
    store: Store
    # The level in force. HUMAN means no model is configured.
    level: Level
    agent_label: str | None = None

    def read(self) -> Snapshot:
        return snapshot(self.store.read(), self.level, self.agent_label)

    def change(self, revision: int, apply: Callable[[Workspace], str]) -> Snapshot:
        """Apply one revision-checked change and answer with the new snapshot."""
        state = self.store.transact(revision, apply)
        return snapshot(state, self.level, self.agent_label)
