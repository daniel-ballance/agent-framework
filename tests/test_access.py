"""Exercise the access review rules without any transport."""

from typing import Any

import pytest

from agent_core.domain.access import FRIDAY, START, Access, Person, Request

PAIR = ["maya-payroll", "maya-admins"]


def maya(access: Access) -> Person:
    return access.people[0]


def active(access: Access) -> set[str]:
    return {grant.id for grant in maya(access).grants if grant.active}


def prepare(access: Access, grants: list[str], **options: Any) -> Request:
    access.command(
        "operator",
        options.pop("source", "person"),
        "request",
        person="maya",
        grants=grants,
        version=maya(access).version,
        **options,
    )
    return access.requests[-1]


def refused(access: Access, match: str, *args: Any, **options: Any) -> None:
    before = access.model_dump()
    with pytest.raises(ValueError, match=match):
        access.command(*args, **options)
    assert access.model_dump() == before


def test_default_review_is_fictional_complete_and_persistable() -> None:
    access = Access()
    assert Access.model_validate_json(access.model_dump_json()) == access
    view = access.view("manager")
    assert view.now == START and view.version == 1 and view.operator_enabled
    assert [who.id for who in view.people] == ["maya", "omar", "priya"]
    first = view.people[0]
    assert (first.name, first.departure) == ("Maya Chen", "Friday")
    assert first.job.startswith("Contract")
    grants = [grant for who in view.people for grant in who.grants]
    assert len({grant.id for grant in grants}) == len(grants)
    assert all(grant.active and grant.impact for grant in grants)
    for who in view.people:
        ways = {grant.via for grant in who.grants}
        assert "direct" in ways and len(ways) > 1
        assert any(grant.unusual for grant in who.grants)
        assert not all(grant.unusual for grant in who.grants)
    view.people[0].grants[0].active = False
    assert access.people[0].grants[0].active


def test_each_role_sees_and_does_only_its_part() -> None:
    access = Access()
    assert access.view("operator").can_request
    assert not access.view("operator").can_approve
    assert access.view("manager").can_approve
    assert not access.view("manager").can_request
    item = prepare(access, PAIR)
    access.command(
        "operator",
        "person",
        "request",
        person="omar",
        grants=["omar-bank"],
        version=1,
    )
    refused(access, "Only the manager", "operator", "person", "approve", request="R1")
    refused(access, "Only the manager", "employee", "person", "reject", request="R1")
    refused(access, "Only the operator", "manager", "person", "cancel", request="R1")
    refused(
        access,
        "Only the operator",
        "manager",
        "person",
        "request",
        person="priya",
        grants=["priya-expenses"],
        version=1,
    )
    for action in ("advance", "reset", "revoke", "restore", "retry", "undo"):
        refused(access, "Only the manager", "operator", "person", action, request="R1")
    refused(access, "Choose one of", "manager", "person", "grant")
    assert item.status == "pending" and len(access.view("manager").requests) == 2

    own = access.view("employee")
    assert [who.id for who in own.people] == ["maya"]
    assert [item.id for item in own.requests] == ["R1"]
    assert [event.request for event in own.history] == ["R1"]
    assert not own.can_request and not own.can_approve
    text = own.model_dump_json()
    assert "Omar" not in text and "Priya" not in text and "R2" not in text


def test_scheduled_request_applies_once_on_friday() -> None:
    access = Access()
    item = prepare(access, PAIR)
    assert (item.id, item.by, item.version, item.timing) == (
        "R1",
        "operator",
        1,
        "friday",
    )
    text = access.command("manager", "person", "approve", request="R1")
    assert "Friday" in text and item.status == "scheduled"
    assert active(access) >= set(PAIR) and maya(access).version == 1
    refused(access, "R1 is scheduled", "manager", "person", "approve", request="R1")
    refused(access, "manager to reject", "operator", "person", "cancel", request="R1")

    assert "R1 applied" in access.command("manager", "person", "advance")
    assert access.now == FRIDAY and item.status == "applied"
    assert not active(access) & set(PAIR)
    assert maya(access).version == access.version == 4
    event = access.history[-1]
    assert (event.at, event.actor, event.request) == (FRIDAY, "manager", "R1")
    assert event.changes == [
        "R1: scheduled → applied",
        "Payroll export, Approve payment files: active → removed",
        "Source repositories, Delete repositories and change branch rules: "
        "active → removed",
    ]
    refused(access, "already Friday", "manager", "person", "advance")
    late = prepare(access, ["maya-code"])
    access.command("manager", "person", "approve", request=late.id)
    assert late.status == "applied"
    versions = [access.version]
    access.command("manager", "person", "undo", request=late.id)
    assert access.version > versions[0] and "maya-code" in active(access)


def test_assistant_may_prepare_and_nothing_else() -> None:
    access = Access()
    item = prepare(access, ["maya-payroll"], source="agent", timing="now")
    assert (item.source, item.by, item.status) == ("agent", "operator", "pending")
    assert access.history[-1].source == "agent" and len(active(access)) == 5
    for role in ("operator", "manager"):
        for action in ("approve", "reject", "cancel", "undo", "retry"):
            refused(access, "assistant can only", role, "agent", action, request="R1")
        for action in ("advance", "revoke", "restore", "reset"):
            refused(access, "assistant can only", role, "agent", action)
    refused(
        access,
        "Only the operator",
        "manager",
        "agent",
        "request",
        person="omar",
        grants=["omar-bank"],
        version=1,
    )
    item.by = "manager"
    refused(access, "not prepared by", "manager", "person", "approve", request="R1")
    item.by = "operator"
    access.command("manager", "person", "approve", request="R1")
    assert item.status == "applied" and "maya-payroll" not in active(access)


def test_request_must_match_the_record_that_was_reviewed() -> None:
    access = Access()
    ask = {"person": "maya", "grants": PAIR}
    refused(access, "Send the version", "operator", "person", "request", **ask)
    refused(access, "has changed", "operator", "person", "request", version=0, **ask)
    refused(
        access,
        "not one of Maya",
        "operator",
        "person",
        "request",
        person="maya",
        grants=["omar-bank"],
        version=1,
    )
    refused(
        access,
        "at least one",
        "operator",
        "person",
        "request",
        person="maya",
        grants=[],
        version=1,
    )
    refused(access, "Choose a person", "operator", "person", "request", version=1)
    first = prepare(access, ["maya-payroll", "maya-payroll"], timing="now")
    assert first.grants == ["maya-payroll"]
    refused(access, "already has R1", "operator", "person", "request", version=1, **ask)
    access.command("manager", "person", "approve", request="R1")
    refused(access, "has changed", "operator", "person", "request", version=1, **ask)
    refused(
        access,
        "no longer has Payroll export",
        "operator",
        "person",
        "request",
        version=maya(access).version,
        **ask,
    )


def test_a_newer_edit_blocks_approval_execution_and_undo() -> None:
    access = Access()
    first = prepare(access, ["maya-payroll"], timing="now")
    access.command("manager", "person", "approve", request=first.id)
    waiting = prepare(access, ["maya-admins"], timing="now")
    access.command("manager", "person", "undo", request=first.id)
    assert first.status == "undone" and "maya-payroll" in active(access)
    refused(access, "R1 is undone", "manager", "person", "undo", request="R1")
    refused(access, "has changed", "manager", "person", "approve", request=waiting.id)
    access.command("operator", "person", "cancel", request=waiting.id)
    assert waiting.status == "cancelled"

    second = prepare(access, ["maya-payroll"], timing="now")
    access.command("manager", "person", "approve", request=second.id)
    scheduled = prepare(access, ["maya-admins"])
    access.command("manager", "person", "approve", request=scheduled.id)
    access.command("manager", "person", "undo", request=second.id)
    text = access.command("manager", "person", "advance")
    assert f"{scheduled.id} cancelled" in text and "maya-admins" in active(access)
    assert "Skipped" in access.history[-1].text

    third = prepare(access, ["maya-payroll"])
    access.command("manager", "person", "approve", request=third.id)
    fourth = prepare(access, ["maya-admins"])
    access.command("manager", "person", "approve", request=fourth.id)
    refused(
        access, "no longer be undone", "manager", "person", "undo", request=third.id
    )
    access.command("manager", "person", "undo", request=fourth.id)
    assert active(access) == {grant.id for grant in maya(access).grants} - {
        "maya-payroll"
    }


def test_partial_failure_retries_only_what_failed() -> None:
    access = Access()
    grants = ["maya-payroll", "maya-admins", "maya-code"]
    item = prepare(access, grants, timing="now")
    text = access.command(
        "manager", "person", "approve", request="R1", simulate_failure=True
    )
    assert "Removed 2 of 3" in text and item.status == "partial"
    assert (item.done, item.failed) == (grants[:2], ["maya-code"])
    assert "maya-code" in active(access)
    assert "still active" in access.history[-1].changes[-1]
    refused(access, "R1 is partial", "manager", "person", "approve", request="R1")

    version = maya(access).version
    access.command("manager", "person", "retry", request="R1", simulate_failure=True)
    assert (item.status, item.done, item.failed) == ("applied", grants, [])
    assert access.history[-1].changes == [
        "R1: partial → applied",
        "Source repositories, Read and push code: active → removed",
    ]
    assert maya(access).version > version
    refused(access, "R1 is applied", "manager", "person", "retry", request="R1")

    again = Access()
    one = prepare(again, ["maya-payroll"])
    two = prepare_for(again, "omar", ["omar-bank", "omar-hr"])
    for item in (one, two):
        again.command("manager", "person", "approve", request=item.id)
    text = again.command("manager", "person", "advance", simulate_failure=True)
    assert "R1 partial, R2 partial" in text
    assert (one.done, one.failed, maya(again).version) == ([], ["maya-payroll"], 1)
    assert (two.done, two.failed) == (["omar-bank"], ["omar-hr"])
    again.command("manager", "person", "undo", request="R2")
    assert all(grant.active for grant in again.people[1].grants)
    again.command("manager", "person", "retry", request="R1")
    assert one.status == "applied" and "maya-payroll" not in active(again)


def prepare_for(access: Access, person: str, grants: list[str]) -> Request:
    who = next(who for who in access.people if who.id == person)
    access.command(
        "operator",
        "person",
        "request",
        person=person,
        grants=grants,
        version=who.version,
    )
    return access.requests[-1]


def test_suspending_the_operator_ends_earlier_requests_for_good() -> None:
    access = Access()
    partial = prepare(access, PAIR, timing="now")
    access.command("manager", "person", "approve", request="R1", simulate_failure=True)
    pending = prepare_for(access, "omar", ["omar-bank"])
    scheduled = prepare_for(access, "priya", ["priya-expenses"])
    access.command("manager", "person", "approve", request=scheduled.id)

    text = access.command("manager", "person", "revoke")
    assert "cancelled 2 open requests" in text
    assert (pending.status, scheduled.status) == ("cancelled", "cancelled")
    assert not access.view("operator").can_request
    refused(access, "already suspended", "manager", "person", "revoke")
    refused(
        access,
        "authority is suspended",
        "operator",
        "agent",
        "request",
        person="omar",
        grants=["omar-bank"],
        version=1,
    )
    refused(access, "authority is suspended", "operator", "person", "cancel")

    access.command("manager", "person", "restore")
    assert access.view("manager").requests[0].retry_blocked is not None
    refused(access, "already active", "manager", "person", "restore")
    for item in (pending, scheduled):
        refused(access, "cancelled", "manager", "person", "approve", request=item.id)
    refused(access, "before the operator", "manager", "person", "retry", request="R1")
    assert access.command("manager", "person", "advance").endswith(
        "nothing was scheduled"
    )
    assert all(grant.active for who in access.people[1:] for grant in who.grants)

    fresh = prepare(access, ["maya-admins"], timing="now")
    access.command("manager", "person", "approve", request=fresh.id)
    assert fresh.status == "applied" and partial.status == "partial"
    assert active(access) == {"maya-warehouse", "maya-scheduler", "maya-code"}


def test_reset_restores_the_fixtures_and_retires_old_versions() -> None:
    access = Access()
    prepare(access, PAIR, timing="now")
    access.command("manager", "person", "approve", request="R1")
    access.command("manager", "person", "revoke")
    stale = maya(access).version
    before = access.version
    access.command("manager", "person", "reset")
    assert access.now == START and access.operator_enabled and not access.requests
    assert len(access.history) == 1 and len(active(access)) == 5
    assert access.version > before
    assert all(who.version == access.version > stale for who in access.people)
    refused(access, "not a current request", "manager", "person", "undo", request="R1")
    for version in (1, stale):
        refused(
            access,
            "has changed",
            "operator",
            "person",
            "request",
            person="maya",
            grants=PAIR,
            version=version,
        )
    assert prepare(access, PAIR).id == "R2"
    assert Access.model_validate_json(access.model_dump_json()) == access
