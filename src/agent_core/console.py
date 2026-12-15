"""Build workspace snapshots for both callers.

Workspace reads and writes share a projection. Other tools can return
smaller results such as an inspection, a proposal or a conversation.
"""

from collections.abc import Callable
from dataclasses import dataclass

from agent_core.automation_log import AutomationLog
from agent_core.levels import Level
from agent_core.surface import Snapshot, snapshot
from agent_core.workspace import Store, Workspace


@dataclass(frozen=True)
class Console:
    store: Store
    # The level in force. HUMAN means no model is configured.
    level: Level
    agent_label: str | None = None
    local_lab: bool = False
    interrupt: bool = False
    study: bool = False

    @property
    def log(self) -> AutomationLog:
        """What automations have done, in the same file as the workspace."""
        return AutomationLog(self.store.path)

    def read(self) -> Snapshot:
        return snapshot(
            self.store.read(),
            self.level,
            self.agent_label,
            self.log.read(),
            self.local_lab,
            self.study,
        )

    def change(
        self,
        revision: int,
        apply: Callable[[Workspace], str],
    ) -> Snapshot:
        """Apply one revision-checked change and answer with the new snapshot."""
        state = self.store.transact(revision, apply)
        return snapshot(
            state,
            self.level,
            self.agent_label,
            self.log.read(),
            self.local_lab,
            self.study,
        )
