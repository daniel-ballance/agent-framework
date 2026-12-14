"""The automations a new workspace starts with.

Both watch the editable demo tables, so a person can make one fire by editing
a row. They ship switched off: nothing runs a model until someone asks for it.
A person can switch them on, run them once, edit or delete them like any other.
"""

from agent_core.automations import Automation, Condition, Interval, Rule

EXAMPLES = [
    Automation(
        title="Queued scenarios",
        prompt="Say which verification scenarios are queued and what each one "
        "checks, and suggest the order to run them in. A person marks one as "
        "running with Update scenario on its row.",
        schedule=Interval(every_seconds=300),
        condition=Condition(
            dataset="Testing & Evals",
            where=[Rule(column="State", op="equals", value="Queued")],
        ),
    ),
    Automation(
        title="Demos left to try",
        prompt="Recommend which hands-on demo to try next and why, in two or "
        "three sentences. Mention any that are already in progress.",
        schedule=Interval(every_seconds=900),
        condition=Condition(
            dataset="MCP Form Demos",
            where=[Rule(column="Status", op="in", value=["Try next", "In progress"])],
            at_least=3,
        ),
    ),
]
