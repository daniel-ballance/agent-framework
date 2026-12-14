"""One explicit development switch for the workshop. No user-supplied paths."""

import os
import runpy
from pathlib import Path
from typing import TYPE_CHECKING

from agent_core.domain import renewals

LOCAL = Path(".agent-core/workshop/adapter.py")

if not TYPE_CHECKING and os.getenv("AGENT_CORE_WORKSHOP") == "1":
    adapter = runpy.run_path(str(LOCAL))
    review = adapter["review"]
    prepare = adapter["prepare"]
    assistant_tools = adapter["assistant_tools"]
else:
    review = renewals.review
    prepare = renewals.prepare
    assistant_tools = renewals.assistant_tools
