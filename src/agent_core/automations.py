"""Automations: a condition checked on a schedule, and a prompt to run when it holds.

An automation is data, like a page. It names a table, says which rows count,
and carries the prompt an unattended agent run is given when rows match. The
check itself is ordinary Python over the same tables the console shows, so
watching costs nothing and no model runs until there is something to report.

This module is the definition and the check. ``automation_log`` keeps what has
run, and ``automation_runs`` does the running.
"""

from collections.abc import Mapping
from typing import Annotated, Literal, Self

from pydantic import Field, StringConstraints, WithJsonSchema, model_validator

from agent_core.definitions import Definition, Title
from agent_core.domain.datasets import Report
from agent_core.domain.sources import SOURCES

MAX_AUTOMATIONS = 12
MAX_PROMPT = 2000

# Advertise the legal table names to the model, as definitions.SourceName does.
TableName = Annotated[
    str, WithJsonSchema({"type": "string", "enum": list(SOURCES["Records"])})
]
Cell = Annotated[str, StringConstraints(max_length=120)]


class Interval(Definition):
    """Check every so many seconds. A minute is the shortest wait."""

    type: Literal["interval"] = "interval"
    every_seconds: int = Field(ge=60, le=86_400)


class Rule(Definition):
    """One test of one cell. ``in`` takes a list; the others take one string."""

    column: str = Field(min_length=1, max_length=64)
    op: Literal["equals", "not_equals", "starts_with", "in"]
    value: Cell | Annotated[list[Cell], Field(min_length=1, max_length=16)]

    @model_validator(mode="after")
    def check_value(self) -> Self:
        if (self.op == "in") != isinstance(self.value, list):
            raise ValueError("Use a list of values with 'in' and one value otherwise")
        return self

    def holds(self, cell: str) -> bool:
        value = self.value
        if isinstance(value, list):
            return cell in value
        if self.op == "starts_with":
            return cell.startswith(value)
        return (cell == value) == (self.op == "equals")

    def words(self) -> str:
        op = self.op.replace("_", " ")
        if isinstance(self.value, list):
            return f"{self.column} is one of {', '.join(self.value)}"
        return f"{self.column} {op} {self.value}"


class Condition(Definition):
    """Rows of one table that pass every rule, and how many it takes."""

    dataset: TableName
    where: list[Rule] = Field(min_length=1, max_length=6)
    at_least: int = Field(default=1, ge=1, le=100)

    @model_validator(mode="after")
    def check_columns(self) -> Self:
        tables = SOURCES["Records"]
        if self.dataset not in tables:
            raise ValueError("Choose a table: " + ", ".join(tables))
        columns = table(self.dataset, {}).columns
        for rule in self.where:
            if rule.column not in columns:
                raise ValueError(
                    f"{self.dataset} has no column {rule.column!r}. "
                    "Choose from: " + ", ".join(columns)
                )
        return self

    def words(self) -> str:
        rows = "a row" if self.at_least == 1 else f"at least {self.at_least} rows"
        rules = " and ".join(rule.words() for rule in self.where)
        return f"{self.dataset} has {rows} where {rules}"


class Automation(Definition):
    """What to watch, how often, and what to ask the agent when it happens."""

    title: Title
    prompt: str = Field(min_length=1, max_length=MAX_PROMPT)
    schedule: Interval
    condition: Condition
    enabled: bool = False
    # The agent asked for this to be switched on. Only a person's save does it.
    awaiting_approval: bool = False
    # The workspace revision that saved it. The server sets this, so every save
    # starts the automation over, even off and straight back on.
    saved_at: int = 0

    def words(self) -> str:
        minutes, seconds = divmod(self.schedule.every_seconds, 60)
        every = f"{minutes} min" if not seconds else f"{self.schedule.every_seconds} s"
        return f"Every {every}: {self.condition.words()}"


def table(dataset: str, edited: Mapping[str, Report]) -> Report:
    """The table as the console shows it: an edited copy wins over the source."""
    found = edited.get(dataset) or SOURCES["Records"][dataset]
    if not isinstance(found, Report):
        raise TypeError(f"{dataset} is not a table")
    return found


def matching(condition: Condition, edited: Mapping[str, Report]) -> list[list[str]]:
    """The rows that pass every rule. The first cell of a row is its key."""
    report = table(condition.dataset, edited)
    at = {name: index for index, name in enumerate(report.columns)}
    return [
        row
        for row in report.rows
        if all(rule.holds(row[at[rule.column]]) for rule in condition.where)
    ]
