import type { Action } from "../lib/console";
import { GALLERY } from "./gallery";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { Clock } from "lucide-react";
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
  act: Action;
  ask: () => void;
}) {
  const simFailId = useId();
  const roleHeadingId = useId();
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

  async function runAction(
    name: Parameters<Action>[0],
    args: Record<string, unknown>,
  ): Promise<boolean> {
    setBusy(true);
    try {
      return await act(name, args);
    } finally {
      setBusy(false);
    }
  }

  async function switchRole(role: AccessRole) {
    if (role === data.role) return;
    await runAction(GALLERY.Access.actions.switchRole, { role });
  }

  async function advanceClock() {
    await runAction(GALLERY.Access.actions.manage, {
      action: "advance",
      ...(simulateFailure ? { simulate_failure: true } : {}),
    });
  }

  async function resetScenario() {
    const ok = await runAction(GALLERY.Access.actions.manage, { action: "reset" });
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
        <h2>Prepare Maya Chen’s departure</h2>
        <p>
          Maya’s contract ends Friday. Which permissions look unusual? Decide what she still needs
          to finish her handover.
        </p>
        <p className="access-clock" data-testid="access-clock">
          <Clock aria-hidden="true" />
          <span>
            Practice clock · <strong>{data.now}</strong>
          </span>
        </p>
        {data.can_approve && (
          <footer className="panel-actions">
            <button
              type="button"
              className={scheduledCount > 0 && !atFriday ? "primary" : undefined}
              data-testid="access-advance-clock"
              disabled={busy || atFriday}
              onClick={() => void advanceClock()}
            >
              {atFriday
                ? "Clock at Friday"
                : `Step clock to Friday${scheduledCount > 0 ? ` (${scheduledCount} scheduled)` : ""}`}
            </button>
          </footer>
        )}
      </section>

      <section className="card access-panel">
        <h2 id={roleHeadingId}>View this tab as</h2>
        <div
          role="group"
          aria-labelledby={roleHeadingId}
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
        <p className="access-hint" aria-live="polite">
          <strong>{ROLE_INFO[data.role].label}:</strong> {ROLE_INFO[data.role].summary}
        </p>
        {(!data.operator_enabled || (data.can_approve && simulateFailure)) && (
          <p className="access-states">
            {!data.operator_enabled && (
              <span className="access-pill is-risk">Operator authority suspended</span>
            )}
            {data.can_approve && simulateFailure && (
              <span className="access-pill is-warn">Simulated failure on</span>
            )}
          </p>
        )}
        <p className="access-hint">
          {data.role === "operator" &&
            pendingCount > 0 &&
            `A manager needs to review ${pendingCount} ${pendingCount === 1 ? "request" : "requests"}. `}
          {data.role === "operator" &&
            scheduledCount > 0 &&
            "A manager can move the clock to Friday. "}
          Try another role in a second tab.
        </p>
      </section>

      <div className="access-layout">
        <div className="access-primary">
          <section className="card access-panel" data-testid="access-people-list">
            <h2>People</h2>
            {data.people.length === 0 ? (
              <p className="access-hint" aria-live="polite">
                No people are visible for this role.
              </p>
            ) : (
              <p className="access-hint" aria-live="polite">
                {data.people.length} {data.people.length === 1 ? "person" : "people"} visible.
                {data.role === "employee" && " You can only see your own record."}
              </p>
            )}

            {data.people.length > 0 && (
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
                      <span className="access-person-meta">
                        {person.departure && <small>Leaves {person.departure}</small>}
                        <small>
                          {summary.active} active
                          {summary.unusualActive > 0 && ` · ${summary.unusualActive} unusual`}
                          {summary.openRequests > 0 && ` · ${summary.openRequests} open`}
                        </small>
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
              onSubmitRequest={(args) => runAction(GALLERY.Access.actions.requestChange, args)}
            />
          )}
        </div>

        <div className="access-secondary">
          <AccessRequests
            data={data}
            busy={busy}
            simulateFailure={simulateFailure}
            onManage={(args) => runAction(GALLERY.Access.actions.manage, args)}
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

                <section className="access-sim-block">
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
                    <footer className="panel-actions">
                      {data.operator_enabled ? (
                        <button
                          type="button"
                          data-testid="access-revoke-operator"
                          disabled={busy}
                          onClick={() =>
                            void runAction(GALLERY.Access.actions.manage, { action: "revoke" })
                          }
                        >
                          Revoke operator authority
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="access-restore-operator"
                          disabled={busy}
                          onClick={() =>
                            void runAction(GALLERY.Access.actions.manage, { action: "restore" })
                          }
                        >
                          Restore operator authority
                        </button>
                      )}
                    </footer>
                  </div>
                </section>

                <section className="access-sim-block">
                  <div className="access-sim-row">
                    <div>
                      <strong>Reset practice scenario</strong>
                      <p className="access-hint">
                        This clears requests and access history in every tab and restores the
                        starting permissions and clock.
                      </p>
                    </div>
                    <footer className="panel-actions">
                      <button
                        type="button"
                        data-testid="access-reset-scenario"
                        disabled={busy}
                        onClick={() => void resetScenario()}
                      >
                        Reset scenario
                      </button>
                    </footer>
                  </div>
                </section>
              </div>
            </details>
          )}

          <AccessHistory data={data} />
        </div>
      </div>
    </div>
  );
}

function AccessBlock({ data }: { data: unknown }) {
  const app = useContext(ApplicationContext);
  const parsed = accessSchema.safeParse(data);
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

export const access = createComponentImplementation(
  { name: "Access", schema: blockProps },
  ({ props }) => <AccessBlock data={props.data} />,
);
