"""Reference implementation for the procurement workshop."""

from datetime import date, timedelta

from agent_core.domain.contracts import TODAY, Contract, Finding


def assistant_tools(level: int) -> frozenset[str]:
    if level < 1:
        return frozenset()
    if level == 1:
        return frozenset({"find_renewals", "inspect_contract"})
    return frozenset({"find_renewals", "inspect_contract", "prepare_renewals"})


def review(row: Contract, today: date = TODAY) -> Finding:
    deadline = row.renewal - timedelta(days=row.notice)
    days = (deadline - today).days
    due = 0 <= days <= 30 and row.number is None
    issue = None
    if row.owner is None:
        issue = "Find an owner before requesting approval."
    elif row.annual >= 75000:
        issue = "Ask Finance to review spending of $75,000 or more."
    evidence = f"{row.notice} days before renewal. "
    if row.number is not None:
        evidence += f"Approval request #{row.number} is waiting for a decision."
    elif days < 0:
        evidence += "The notice deadline has passed."
    elif due:
        evidence += f"Notice is due in {days} days."
    else:
        evidence += "Outside the next 30 days."
    return Finding(
        contract=row, deadline=deadline, due=due, exception=issue, evidence=evidence
    )


def prepare(row: Contract, version: int) -> str:
    item = review(row)
    if row.version != version:
        raise ValueError("The contract changed. Refresh it before preparing a request.")
    if not item.due:
        raise ValueError("Choose an upcoming renewal without a request.")
    if item.exception is not None:
        raise ValueError(item.exception)
    return (
        f"Request approval for {row.supplier} at ${row.annual:,} per year. "
        f"{row.owner} needs a decision by {item.deadline:%d %b %Y}."
    )
