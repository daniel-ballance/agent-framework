"""A fictional contractor access review: one role asks, another decides.

Every change to a person's access goes through a request. The operator prepares
it against the version of the record they reviewed, a manager approves it, and
it is applied now or when the fictional clock reaches Friday. An assistant may
prepare a request for the operator and nothing else.
"""

from typing import Literal, get_args

from pydantic import BaseModel, Field

Role = Literal["employee", "operator", "manager"]
Source = Literal["person", "agent"]
Timing = Literal["now", "friday"]
Status = Literal[
    "pending", "scheduled", "applied", "rejected", "cancelled", "undone", "partial"
]

START = "Wednesday 09:00"
FRIDAY = "Friday 17:00"
OPEN: tuple[Status, ...] = ("pending", "scheduled", "partial")
# Who may take each action, how to name it, and how to name its result.
ACTIONS: dict[str, tuple[Role, str, str]] = {
    "request": ("operator", "prepare a request", "prepared"),
    "cancel": ("operator", "cancel a request", "cancelled"),
    "approve": ("manager", "approve a request", "approved"),
    "reject": ("manager", "reject a request", "rejected"),
    "retry": ("manager", "retry a request", "retried"),
    "undo": ("manager", "undo a request", "undone"),
    "advance": ("manager", "advance the clock", "advanced"),
    "revoke": ("manager", "suspend the operator", "suspended"),
    "restore": ("manager", "restore the operator", "restored"),
    "reset": ("manager", "reset the exercise", "reset"),
}


class Grant(BaseModel):
    id: str
    system: str
    via: str
    permission: str
    unusual: str | None = None
    impact: str
    active: bool = True


class Person(BaseModel):
    id: str
    name: str
    job: str
    departure: str | None = None
    version: int = 1
    grants: list[Grant]


class Request(BaseModel):
    """A proposal to remove some of one person's access."""

    id: str
    person: str
    grants: list[str]
    version: int
    timing: Timing
    status: Status = "pending"
    by: Role = "operator"
    source: Source
    failed: list[str] = Field(default_factory=list)
    done: list[str] = Field(default_factory=list)
    after: int | None = None
    authority: int = 1
    retry_blocked: str | None = None


class Event(BaseModel):
    at: str
    actor: Role
    source: Source
    request: str | None = None
    person: str | None = None
    text: str
    changes: list[str] = Field(default_factory=list)


class AccessView(BaseModel):
    """What one role may see. History runs from oldest to newest."""

    role: Role
    now: str
    people: list[Person]
    requests: list[Request]
    history: list[Event]
    version: int
    can_request: bool
    can_approve: bool
    operator_enabled: bool


def _grant(
    id: str, system: str, via: str, permission: str, impact: str, unusual: str = ""
) -> Grant:
    return Grant(
        id=id,
        system=system,
        via=via,
        permission=permission,
        impact=impact,
        unusual=unusual or None,
    )


def examples() -> list[Person]:
    """Three invented people. The first is the employee every role can see."""
    return [
        Person(
            id="maya",
            name="Maya Chen",
            job="Contract data engineer, Finance systems",
            departure="Friday",
            grants=[
                _grant(
                    "maya-warehouse",
                    "Finance data warehouse",
                    "Finance analysts",
                    "Read reporting tables",
                    "Maya can no longer run the month-end revenue report. "
                    "Nobody else in Finance has been shown how.",
                ),
                _grant(
                    "maya-scheduler",
                    "Pipeline scheduler",
                    "direct",
                    "Edit and run data jobs",
                    "The nightly ledger load keeps running, but Maya cannot fix "
                    "it if it fails before her handover on Thursday.",
                ),
                _grant(
                    "maya-payroll",
                    "Payroll export",
                    "direct",
                    "Approve payment files",
                    "Thursday's payroll file needs another approver. "
                    "The payroll lead is the only other one.",
                    "Contractors do not normally approve payments. Granted in "
                    "March to cover a colleague's leave and never removed.",
                ),
                _grant(
                    "maya-code",
                    "Source repositories",
                    "Contractors",
                    "Read and push code",
                    "Maya cannot push the two handover fixes still in review.",
                ),
                _grant(
                    "maya-admins",
                    "Source repositories",
                    "Platform admins",
                    "Delete repositories and change branch rules",
                    "No effect on her handover. She keeps ordinary write access "
                    "through the Contractors group.",
                    "No other contractor is in Platform admins. Maya was added "
                    "during an outage in June.",
                ),
            ],
        ),
        Person(
            id="omar",
            name="Omar Haddad",
            job="Payroll lead",
            grants=[
                _grant(
                    "omar-payroll",
                    "Payroll export",
                    "Payroll approvers",
                    "Approve payment files",
                    "Nobody else on staff can approve payroll. Payments stop "
                    "until a second approver is named.",
                ),
                _grant(
                    "omar-bank",
                    "Bank portal",
                    "direct",
                    "Submit payment files to the bank",
                    "Approved payroll files wait until the finance director "
                    "submits them by hand.",
                    "Omar both approves and submits payroll. These duties are "
                    "normally held by two people.",
                ),
                _grant(
                    "omar-hr",
                    "HR records",
                    "Payroll team",
                    "Read salary and bank details",
                    "Omar cannot check a salary change against the HR record "
                    "before approving it.",
                ),
            ],
        ),
        Person(
            id="priya",
            name="Priya Nair",
            job="Finance analyst",
            grants=[
                _grant(
                    "priya-warehouse",
                    "Finance data warehouse",
                    "Finance analysts",
                    "Read reporting tables",
                    "Priya cannot prepare the weekly cash forecast.",
                ),
                _grant(
                    "priya-scheduler",
                    "Pipeline scheduler",
                    "direct",
                    "View job runs",
                    "Priya cannot see whether last night's ledger load finished "
                    "before she reports on it.",
                ),
                _grant(
                    "priya-expenses",
                    "Expenses archive",
                    "direct",
                    "Administer all claims",
                    "No effect on current work. Auditors' requests for old "
                    "claims go to the finance director instead.",
                    "The expenses system was retired last year. Priya kept "
                    "administrator access from the migration.",
                ),
            ],
        ),
    ]


def _items(count: int) -> str:
    return f"{count} access item{'' if count == 1 else 's'}"


def _move(item: Request, status: Status) -> str:
    change = f"{item.id}: {item.status} → {status}"
    item.status = status
    return change


class Access(BaseModel):
    """The whole exercise. `command` is the only way to change it."""

    now: str = START
    people: list[Person] = Field(default_factory=examples)
    requests: list[Request] = Field(default_factory=list)
    history: list[Event] = Field(default_factory=list)
    version: int = 1
    operator_enabled: bool = True
    authority: int = 1
    serial: int = 0

    def view(self, role: Role) -> AccessView:
        if role not in get_args(Role):
            raise ValueError("Choose employee, operator or manager.")
        people, requests, history = self.people, self.requests, self.history
        if role == "employee":
            own = self.people[0].id
            people = self.people[:1]
            requests = [item for item in requests if item.person == own]
            history = [event for event in history if event.person == own]
        view = AccessView(
            role=role,
            now=self.now,
            people=people,
            requests=requests,
            history=history,
            version=self.version,
            can_request=role == "operator" and self.operator_enabled,
            can_approve=role == "manager",
            operator_enabled=self.operator_enabled,
        ).model_copy(deep=True)
        for request in view.requests:
            if request.status == "partial":
                request.retry_blocked = self._stale(request, request.after)
        return view

    def command(
        self,
        role: Role,
        source: Source,
        action: str,
        *,
        person: str | None = None,
        grants: list[str] | None = None,
        version: int | None = None,
        request: str | None = None,
        timing: Timing = "friday",
        simulate_failure: bool = False,
    ) -> str:
        """Apply one action, or raise ValueError and leave everything as it was."""
        rule = ACTIONS.get(action)
        if rule is None:
            raise ValueError(f"Choose one of: {', '.join(ACTIONS)}.")
        if (
            role not in get_args(Role)
            or source not in get_args(Source)
            or timing not in get_args(Timing)
        ):
            raise ValueError("Choose a known role, source and timing.")
        if source == "agent" and action != "request":
            raise ValueError(
                "The assistant can only prepare a request for the operator. "
                f"A person must {rule[1]}."
            )
        if role != rule[0]:
            raise ValueError(
                f"Only the {rule[0]} can {rule[1]}. You are acting as the {role}."
            )
        if role == "operator" and not self.operator_enabled:
            raise ValueError(
                "The operator's authority is suspended. A manager must restore it."
            )
        options = (source, action, person, grants, version, request, timing)
        # Rehearse on a copy, so a refusal at any step leaves this one untouched.
        Access._run(self.model_copy(deep=True), *options, simulate_failure)
        return self._run(*options, simulate_failure)

    def _run(
        self,
        source: Source,
        action: str,
        person: str | None,
        grants: list[str] | None,
        version: int | None,
        request: str | None,
        timing: Timing,
        fail: bool,
    ) -> str:
        self.version += 1
        match action:
            case "request":
                return self._request(source, person, grants, version, timing)
            case "advance":
                return self._advance(fail)
            case "revoke" | "restore":
                return self._authority(action == "restore")
            case "reset":
                return self._reset()
        return self._decide(action, self._find(request), fail)

    def _person(self, id: str | None) -> Person:
        for who in self.people:
            if who.id == id:
                return who
        raise ValueError("Choose a person from the review.")

    def _find(self, id: str | None) -> Request:
        if id is None:
            raise ValueError("Choose a request.")
        for item in self.requests:
            if item.id == id:
                return item
        raise ValueError(f"{id} is not a current request. A reset may have cleared it.")

    def _log(
        self,
        actor: Role,
        text: str,
        changes: list[str],
        item: Request | None = None,
        source: Source = "person",
    ) -> str:
        self.history.append(
            Event(
                at=self.now,
                actor=actor,
                source=source,
                request=item.id if item else None,
                person=item.person if item else None,
                text=text,
                changes=changes,
            )
        )
        return text

    def _stale(self, item: Request, expected: int | None) -> str | None:
        """Why this request may not touch the record any more, if it may not."""
        who = self._person(item.person)
        if item.authority != self.authority:
            return (
                f"{item.id} was prepared before the operator's authority was "
                "suspended. Ask the operator to prepare a new request."
            )
        if who.version != expected:
            return (
                f"{who.name}'s record has changed since {item.id}. Ask the "
                "operator to review it and prepare a new request."
            )
        return None

    def _request(
        self,
        source: Source,
        person: str | None,
        grants: list[str] | None,
        version: int | None,
        timing: Timing,
    ) -> str:
        who = self._person(person)
        if version is None:
            raise ValueError(f"Send the version of {who.name}'s record you reviewed.")
        if version != who.version:
            raise ValueError(
                f"{who.name}'s record has changed since you reviewed it. "
                "Read it again and prepare the request from the latest version."
            )
        for item in self.requests:
            current = item.authority == self.authority
            if item.person == who.id and item.status in OPEN and current:
                raise ValueError(
                    f"{who.name} already has {item.id} {item.status}. "
                    "Finish or cancel it before preparing another."
                )
        chosen = list(dict.fromkeys(grants or []))
        if not chosen:
            raise ValueError("Choose at least one access item to remove.")
        known = {grant.id: grant for grant in who.grants}
        for id in chosen:
            if id not in known:
                raise ValueError(f"{id} is not one of {who.name}'s access items.")
            if not known[id].active:
                raise ValueError(
                    f"{who.name} no longer has {known[id].system} access "
                    f"({known[id].permission}). Leave it out."
                )
        self.serial += 1
        item = Request(
            id=f"R{self.serial}",
            person=who.id,
            grants=chosen,
            version=who.version,
            timing=timing,
            source=source,
            authority=self.authority,
        )
        self.requests.append(item)
        when = "now" if timing == "now" else "on Friday"
        text = f"Prepared {item.id} to remove {_items(len(chosen))} from {who.name}"
        return self._log("operator", f"{text} {when}", [], item, source)

    def _decide(self, action: str, item: Request, fail: bool) -> str:
        who = self._person(item.person)
        allowed: dict[str, tuple[Status, ...]] = {
            "approve": ("pending",),
            "cancel": ("pending",),
            "reject": ("pending", "scheduled"),
            "retry": ("partial",),
            "undo": ("applied", "partial"),
        }
        if item.status not in allowed[action]:
            hint = (
                " Ask a manager to reject it."
                if (action, item.status) == ("cancel", "scheduled")
                else ""
            )
            raise ValueError(
                f"{item.id} is {item.status}, so it cannot be "
                f"{ACTIONS[action][2]}.{hint}"
            )
        match action:
            case "cancel":
                change = _move(item, "cancelled")
                return self._log("operator", f"Cancelled {item.id}", [change], item)
            case "reject":
                text = f"Rejected {item.id}. {who.name}'s access is unchanged"
                return self._log("manager", text, [_move(item, "rejected")], item)
            case "undo":
                return self._undo(item, who)
        if item.by != "operator":
            raise ValueError(
                f"{item.id} was not prepared by the operator, so a manager "
                "cannot approve it. Reject it instead."
            )
        retry = action == "retry"
        reason = self._stale(item, item.after if retry else item.version)
        if reason is not None:
            raise ValueError(reason)
        if retry:
            text, changes = self._execute(item, item.failed, False)
            return self._log("manager", f"Retried {item.id}. {text}", changes, item)
        if item.timing == "friday" and self.now != FRIDAY:
            text = f"Approved {item.id}. It will apply on Friday"
            return self._log("manager", text, [_move(item, "scheduled")], item)
        text, changes = self._execute(item, item.grants, fail)
        return self._log("manager", f"Approved {item.id}. {text}", changes, item)

    def _execute(
        self, item: Request, targets: list[str], fail: bool
    ) -> tuple[str, list[str]]:
        """Remove the targets. A simulated failure leaves the last one untouched."""
        who = self._person(item.person)
        known = {grant.id: grant for grant in who.grants}
        broken = targets[-1:] if fail else []
        done = [id for id in targets if id not in broken]
        changes: list[str] = []
        for id in targets:
            grant = known[id]
            label = f"{grant.system}, {grant.permission}"
            if id in broken:
                changes.append(f"{label}: active → still active (no confirmation)")
            else:
                grant.active = False
                changes.append(f"{label}: active → removed")
        if done:
            who.version = self.version
        item.done += done
        item.failed = broken
        item.after = who.version
        changes.insert(0, _move(item, "partial" if broken else "applied"))
        if broken:
            return (
                f"Removed {len(done)} of {_items(len(targets))} from {who.name}. "
                f"{len(broken)} failed and can be retried"
            ), changes
        return f"Removed {_items(len(done))} from {who.name}", changes

    def _undo(self, item: Request, who: Person) -> str:
        if who.version != item.after:
            raise ValueError(
                f"{who.name}'s record has changed since {item.id} was applied, "
                "so it can no longer be undone here."
            )
        changes = [_move(item, "undone")]
        for grant in who.grants:
            if grant.id in item.done:
                grant.active = True
                changes.append(f"{grant.system}, {grant.permission}: removed → active")
        text = f"Undid {item.id} and restored {_items(len(item.done))} to {who.name}"
        if item.done:
            who.version = self.version
        item.done, item.failed, item.after = [], [], who.version
        return self._log("manager", text, changes, item)

    def _advance(self, fail: bool) -> str:
        if self.now == FRIDAY:
            raise ValueError(f"It is already {FRIDAY}. Reset the exercise to go back.")
        change = f"Clock: {self.now} → {FRIDAY}"
        self.now = FRIDAY
        self._log("manager", f"Moved the clock to {FRIDAY}", [change])
        outcomes: list[str] = []
        for item in [item for item in self.requests if item.status == "scheduled"]:
            reason = self._stale(item, item.version)
            if reason is not None:
                change = _move(item, "cancelled")
                self._log("manager", f"Skipped {item.id}. {reason}", [change], item)
            else:
                text, changes = self._execute(item, item.grants, fail)
                self._log("manager", f"Applied {item.id}. {text}", changes, item)
            outcomes.append(f"{item.id} {item.status}")
        summary = ", ".join(outcomes) or "nothing was scheduled"
        return f"Moved the clock to {FRIDAY}: {summary}"

    def _authority(self, enable: bool) -> str:
        if enable == self.operator_enabled:
            state = "active" if enable else "suspended"
            raise ValueError(f"The operator's authority is already {state}.")
        self.operator_enabled = enable
        if enable:
            text = "Restored the operator's authority. Earlier requests stay cancelled"
            return self._log("manager", text, ["Operator: suspended → active"])
        self.authority += 1
        stopped = [r for r in self.requests if r.status in ("pending", "scheduled")]
        for item in stopped:
            text = f"Cancelled {item.id} because the operator's authority was suspended"
            self._log("manager", text, [_move(item, "cancelled")], item)
        text = (
            "Suspended the operator's authority and cancelled "
            f"{len(stopped)} open request{'' if len(stopped) == 1 else 's'}"
        )
        return self._log("manager", text, ["Operator: active → suspended"])

    def _reset(self) -> str:
        self.people = examples()
        for who in self.people:
            who.version = self.version
        self.requests, self.history = [], []
        self.now, self.operator_enabled = START, True
        self.authority += 1
        text = "Reset the exercise. Earlier requests and record versions no longer work"
        return self._log("manager", text, [])
