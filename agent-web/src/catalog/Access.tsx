import { useContext, useEffect, useId, useRef, useState } from "react";
import { createComponentImplementation } from "@a2ui/react";
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  FastForward,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { ApplicationContext } from "../ApplicationContext";
import {
  accessRoles,
  accessSchema,
  findPerson,
  ROLE_INFO,
  summarizePerson,
  type AccessRole,
  type AccessView,
} from "../lib/access";
import { AccessDetail } from "./AccessDetail";
import { AccessHistory } from "./AccessHistory";
import { AccessRequests } from "./AccessRequests";
import { blockProps } from "./shared";
import "../styles/access.css";

function AccessFallback() {
  return (
    <section className="card access-fallback" data-testid="access-fallback">
      <h2>Access review</h2>
      <p>
        Live access review data isn’t attached to this view. Open the Access Review page to inspect
        Maya Chen’s permissions, switch roles and test approvals.
      </p>
    </section>
  );
}

function AccessWorkspace({
  data,
  agentEnabled,
  selected,
  select,
  act,
  ask,
}: {
  data: AccessView;
  agentEnabled: boolean;
  selected: string | null;
  select: (id: string | null) => void;
  act: (name: string, args: Record<string, unknown>) => Promise<boolean>;
  ask: () => void;
}) {
  const simFailId = useId();
  const [busy, setBusy] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef(select);
  selectRef.current = select;

  const selectedPerson =
    (selected ? findPerson(data.people, selected) : undefined) ?? data.people[0] ?? null;
  const resolvedId = selectedPerson?.id ?? null;

  useEffect(() => {
    if (resolvedId !== selected) {
      selectRef.current(resolvedId);
    }
  }, [resolvedId, selected]);

  const scheduledCount = data.requests.filter((req) => req.status === "scheduled").length;
  const pendingCount = data.requests.filter((req) => req.status === "pending").length;
  const atFriday = /^friday\b/i.test(data.now.trim());

  async function runAction(name: string, args: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    try {
      return await act(name, args);
    } finally {
      setBusy(false);
    }
  }

  async function switchRole(role: AccessRole) {
    if (role === data.role) return;
    await runAction("switch_access_role", { role });
  }

  async function advanceClock() {
    await runAction("manage_access", {
      action: "advance",
      ...(simulateFailure ? { simulate_failure: true } : {}),
    });
  }

  async function resetScenario() {
    const ok = await runAction("manage_access", { action: "reset" });
    if (ok) {
      setSimulateFailure(false);
    }
  }

  function handleSelectPerson(personId: string) {
    select(personId);
    const root = rootRef.current;
    if (root && root.clientWidth > 0) {
      requestAnimationFrame(() => {
        const detail = root.querySelector<HTMLElement>("#access-person-detail");
        detail?.focus({ preventScroll: true });
        detail?.scrollIntoView({ block: "start" });
      });
    }
  }

  return (
    <div ref={rootRef} className="access" data-testid="access-review" aria-busy={busy}>
      <section className="access-intro">
        <div className="access-intro-copy">
          <h2>Prepare Maya Chen’s departure</h2>
          <p>
            Maya’s contract ends Friday. Which permissions look unusual? Decide what she still needs
            to finish her handover.
          </p>
        </div>
        <div className="access-clock-bar">
          <div className="access-clock-pill" data-testid="access-clock">
            <Clock aria-hidden="true" />
            <span>
              <small>Practice clock</small>
              <strong>{data.now}</strong>
            </span>
          </div>
          {data.can_approve && (
            <button
              type="button"
              className={scheduledCount > 0 && !atFriday ? "primary" : undefined}
              data-testid="access-advance-clock"
              disabled={busy || atFriday}
              onClick={() => void advanceClock()}
            >
              <FastForward aria-hidden="true" />
              {atFriday
                ? "Clock at Friday"
                : `Step clock to Friday${scheduledCount > 0 ? ` (${scheduledCount} scheduled)` : ""}`}
            </button>
          )}
        </div>
      </section>

      <section className="card access-role-bar">
        <div className="access-role-top">
          <div className="access-role-label">
            <strong>View this tab as</strong>
            <small>Try another role in a second tab</small>
          </div>
          <div
            role="group"
            aria-label="View this tab as"
            className="access-role-group"
            data-testid="access-role-switcher"
          >
            {accessRoles.map((role) => (
              <button
                key={role}
                type="button"
                data-testid={`access-role-${role}`}
                aria-pressed={data.role === role}
                disabled={busy}
                onClick={() => void switchRole(role)}
              >
                <span>{ROLE_INFO[role].label}</span>
                <small>{ROLE_INFO[role].short}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="access-role-foot">
          <p className="access-role-summary" aria-live="polite">
            <strong>{ROLE_INFO[data.role].label}:</strong> {ROLE_INFO[data.role].summary}
          </p>
          <div className="access-status-pills">
            {!data.operator_enabled && (
              <span className="access-pill is-risk">
                <ShieldOff aria-hidden="true" />
                Operator authority suspended
              </span>
            )}
            {data.can_approve && simulateFailure && (
              <span className="access-pill is-warn">
                <AlertTriangle aria-hidden="true" />
                Simulated failure on
              </span>
            )}
            {data.role === "operator" && pendingCount > 0 && (
              <span className="access-pill is-info">
                A manager needs to review {pendingCount}{" "}
                {pendingCount === 1 ? "request" : "requests"}
              </span>
            )}
            {data.role === "operator" && scheduledCount > 0 && (
              <span className="access-pill is-info">A manager can move the clock to Friday</span>
            )}
          </div>
        </div>
      </section>

      <div className="access-layout">
        <div className="access-primary">
          <section className="card access-panel" data-testid="access-people-list">
            <div className="access-panel-head">
              <h2>People</h2>
              <small aria-live="polite">
                {data.people.length} {data.people.length === 1 ? "person" : "people"} visible
              </small>
            </div>

            {data.role === "employee" && (
              <p className="access-hint">You can only see your own record.</p>
            )}

            {data.people.length === 0 ? (
              <p className="access-hint">No people are visible for this role.</p>
            ) : (
              <div className="access-people">
                {data.people.map((person) => {
                  const summary = summarizePerson(person, data.requests);
                  const isSelected = selectedPerson?.id === person.id;
                  return (
                    <button
                      key={person.id}
                      type="button"
                      className="access-person"
                      data-testid={`access-person-${person.id}`}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectPerson(person.id)}
                    >
                      <span className="access-person-main">
                        <strong>{person.name}</strong>
                        <small>{person.job}</small>
                      </span>
                      <span className="access-person-tags">
                        {person.departure && (
                          <span className="access-pill is-warn">
                            <CalendarClock aria-hidden="true" />
                            Leaves {person.departure}
                          </span>
                        )}
                        <span className="access-pill is-good">{summary.active} active</span>
                        {summary.unusualActive > 0 && (
                          <span className="access-pill is-warn">
                            {summary.unusualActive} unusual
                          </span>
                        )}
                        {summary.openRequests > 0 && (
                          <span className="access-pill is-info">{summary.openRequests} open</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {selectedPerson && (
            <AccessDetail
              key={JSON.stringify([
                data.role,
                data.can_request,
                selectedPerson.id,
                selectedPerson.version,
                atFriday,
              ])}
              person={selectedPerson}
              data={data}
              agentEnabled={agentEnabled}
              busy={busy}
              onAsk={ask}
              onSubmitRequest={(args) => runAction("request_access_change", args)}
            />
          )}
        </div>

        <div className="access-secondary">
          <AccessRequests
            data={data}
            busy={busy}
            simulateFailure={simulateFailure}
            onManage={(args) => runAction("manage_access", args)}
          />

          {data.role === "manager" && data.can_approve && (
            <details className="card access-sim" data-testid="access-simulation-details">
              <summary data-testid="access-simulation-summary">
                Simulation &amp; recovery controls
              </summary>
              <div className="access-sim-body">
                <p className="access-hint">
                  Optional manager exercises for testing partial failures, revoked authority and
                  resetting the practice data.
                </p>

                <div className="access-sim-block">
                  <div className="access-check-row">
                    <input
                      type="checkbox"
                      id={simFailId}
                      data-testid="access-simulate-failure"
                      checked={simulateFailure}
                      disabled={busy}
                      aria-describedby={`${simFailId}-hint`}
                      onChange={(e) => setSimulateFailure(e.target.checked)}
                    />
                    <label htmlFor={simFailId}>Simulate one failed removal per request</label>
                  </div>
                  <p id={`${simFailId}-hint`} className="access-hint">
                    One permission will stay active. Check the result, then retry that permission.
                  </p>
                </div>

                <div className="access-sim-block">
                  <div className="access-sim-row">
                    <div>
                      <strong>
                        Operator authority: {data.operator_enabled ? "Active" : "Suspended"}
                      </strong>
                      <p className="access-hint">
                        {data.operator_enabled
                          ? "This cancels pending and scheduled requests. Restoring permission won’t bring them back."
                          : "Operators cannot submit requests until authority is restored."}
                      </p>
                    </div>
                    {data.operator_enabled ? (
                      <button
                        type="button"
                        data-testid="access-revoke-operator"
                        disabled={busy}
                        onClick={() => void runAction("manage_access", { action: "revoke" })}
                      >
                        <ShieldAlert aria-hidden="true" />
                        Revoke operator authority
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="primary"
                        data-testid="access-restore-operator"
                        disabled={busy}
                        onClick={() => void runAction("manage_access", { action: "restore" })}
                      >
                        <ShieldCheck aria-hidden="true" />
                        Restore operator authority
                      </button>
                    )}
                  </div>
                </div>

                <div className="access-sim-block">
                  <div className="access-sim-row">
                    <div>
                      <strong>Reset practice scenario</strong>
                      <p className="access-hint">
                        This clears requests and access history in every tab and restores the
                        starting permissions and clock.
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="access-reset-scenario"
                      disabled={busy}
                      onClick={() => void resetScenario()}
                    >
                      <RotateCcw aria-hidden="true" />
                      Reset scenario
                    </button>
                  </div>
                </div>
              </div>
            </details>
          )}

          <AccessHistory data={data} />
        </div>
      </div>
    </div>
  );
}

function AccessBlock() {
  const app = useContext(ApplicationContext);
  const parsed = accessSchema.safeParse(app?.view.application?.data);
  if (!app || !parsed.success) {
    return <AccessFallback />;
  }
  return (
    <AccessWorkspace
      data={parsed.data}
      agentEnabled={app.view.agentEnabled}
      selected={app.selected}
      select={app.select}
      act={app.act}
      ask={app.ask}
    />
  );
}

export const access = createComponentImplementation({ name: "Access", schema: blockProps }, () => (
  <AccessBlock />
));
