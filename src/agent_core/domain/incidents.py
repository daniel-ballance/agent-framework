"""A small service desk to demonstrate selection, proposals and durable outcomes."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Owner = Literal["Unassigned", "Jo", "Sam"]
Status = Literal["Open", "In progress", "Resolved"]
Priority = Literal["P1", "P2", "P3"]
Action = Literal["owner", "status", "note"]
Value = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
]


class Query(BaseModel):
    """A saved view contains just this query. The rows are always read afresh."""

    model_config = ConfigDict(extra="forbid")
    priority: Priority | None = None
    owner: Owner | None = None
    status: Status | None = None
    search: str = Field(default="", max_length=80)
    sort: Literal["priority", "due"] = "priority"


class Selection(BaseModel):
    query: Query
    selected: str | None = Field(default=None, max_length=12)


class Note(BaseModel):
    author: str
    time: str
    text: str


class Incident(BaseModel):
    id: str
    title: str
    due: str
    priority: Priority
    owner: Owner = "Unassigned"
    status: Status = "Open"
    notes: list[Note]
    version: int = 1

    def matches(self, query: Query) -> bool:
        return (
            query.priority in (None, self.priority)
            and query.owner in (None, self.owner)
            and query.status in (None, self.status)
            and query.search.strip().lower() in f"{self.id} {self.title}".lower()
        )


def examples() -> list[Incident]:
    return [
        Incident(
            id="INC001",
            title="Payroll export failed",
            priority="P1",
            due="11:00",
            notes=[
                Note(
                    author="Maya · Payroll",
                    time="09:30",
                    text="The bank did not receive the payroll file. "
                    "We have until 11:00 to submit it.",
                ),
                Note(
                    author="Sam · Operations",
                    time="09:42",
                    text="The export job stopped after last night's update. "
                    "Jo owns the payroll integration. No retry yet.",
                ),
            ],
        ),
        Incident(
            id="INC002",
            title="New hire can't sign in",
            priority="P2",
            due="10:30",
            owner="Sam",
            status="In progress",
            notes=[
                Note(
                    author="Sam · Operations",
                    time="09:35",
                    text="Account created. Waiting for the welcome email.",
                )
            ],
        ),
        Incident(
            id="INC003",
            title="Invoices missing from billing",
            priority="P1",
            due="12:00",
            notes=[
                Note(
                    author="Riya · Finance",
                    time="09:50",
                    text="Three approved invoices are missing from the noon run.",
                )
            ],
        ),
        Incident(
            id="INC004",
            title="Meeting room display offline",
            priority="P3",
            due="16:00",
            owner="Jo",
            notes=[
                Note(
                    author="Eli · Facilities",
                    time="09:15",
                    text="The display outside room 4B is blank. Bookings still work.",
                )
            ],
        ),
    ]


class Proposal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: UUID = Field(default_factory=uuid4)
    record: str
    title: str
    version: int
    field: Action
    before: str
    after: Value


class Receipt(BaseModel):
    actor: Literal["person"] = "person"
    proposal: Proposal
    result: Literal["applied", "cancelled", "undone"]
    at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    version: int
    revision: int
    undone_at: datetime | None = None
    undone_revision: int | None = None


class Desk(BaseModel):
    rows: list[Incident] = Field(default_factory=examples)
    receipts: dict[UUID, Receipt] = Field(default_factory=dict)

    def get(self, record: str) -> Incident:
        for row in self.rows:
            if row.id == record:
                return row
        raise ValueError("Choose an incident from the queue.")

    def find(self, query: Query) -> list[Incident]:
        rows = [row for row in self.rows if row.matches(query)]
        return sorted(rows, key=lambda r: (getattr(r, query.sort), r.due))

    def propose(self, record: str, field: Action, value: str) -> Proposal:
        row = self.get(record)
        before = ""
        if field != "note":
            before = getattr(row, field)
            if before == value:
                raise ValueError(f"{row.id} already has that {field}.")
            Incident.model_validate({**row.model_dump(), field: value})
        return Proposal(
            record=row.id,
            title=row.title,
            version=row.version,
            field=field,
            before=before,
            after=value,
        )

    def decide(self, proposal: Proposal, confirm: bool, revision: int) -> str:
        if proposal.operation in self.receipts:
            raise ValueError("That request has already been handled. Check its result.")
        row = self.get(proposal.record)
        if confirm:
            if row.version != proposal.version:
                raise ValueError(
                    f"{row.id} changed. Review its latest details and try again."
                )
            expected = self.propose(row.id, proposal.field, proposal.after)
            if (
                expected.model_copy(update={"operation": proposal.operation})
                != proposal
            ):
                raise ValueError("The details changed. Review the incident again.")
            if proposal.field == "note":
                row.notes.append(
                    Note(
                        author="You",
                        time=datetime.now(UTC).strftime("%H:%M UTC"),
                        text=proposal.after,
                    )
                )
            else:
                setattr(row, proposal.field, proposal.after)
            row.version += 1
        self.receipts[proposal.operation] = Receipt(
            proposal=proposal,
            result="applied" if confirm else "cancelled",
            version=row.version,
            revision=revision,
        )
        if not confirm:
            return f"Cancelled {row.id} {proposal.field} change"
        if proposal.field == "note":
            return f"Added a note to {row.id}"
        return (
            f"Changed {row.id} {proposal.field} "
            f"from {proposal.before} to {proposal.after}"
        )

    def undo(self, operation: UUID, revision: int) -> str:
        receipt = self.receipts.get(operation)
        if (
            not receipt
            or receipt.result != "applied"
            or receipt.proposal.field == "note"
        ):
            raise ValueError(
                "Only an applied assignment or status change can be undone."
            )
        proposal = receipt.proposal
        row = self.get(proposal.record)
        if receipt.version != row.version:
            raise ValueError(
                "Someone updated this incident. Review it before making another change."
            )
        setattr(row, proposal.field, proposal.before)
        row.version += 1
        receipt.result = "undone"
        receipt.undone_at = datetime.now(UTC)
        receipt.undone_revision = revision
        receipt.version = row.version
        return f"Restored {row.id} {proposal.field} to {proposal.before}"


class Results(BaseModel):
    kind: Literal["results"] = "results"
    query: Query
    rows: list[Incident]
    at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class Detail(BaseModel):
    kind: Literal["detail"] = "detail"
    row: Incident
    at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class Review(BaseModel):
    kind: Literal["proposal"] = "proposal"
    proposal: Proposal
