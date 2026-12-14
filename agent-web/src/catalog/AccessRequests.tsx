import { AlertTriangle, Check, Clock, RefreshCw, RotateCcw, Undo2, X } from "lucide-react";
import {
  findGrant,
  findPerson,
  isActionableStatus,
  roleLabel,
  sourceLabel,
  STATUS_INFO,
  timingLabel,
  viaLabel,
  type AccessRequest,
  type AccessView,
} from "../lib/access";

type ManageArgs = {
  action: "approve" | "reject" | "cancel" | "undo" | "retry";
  request: string;
  simulate_failure?: boolean;
};

type Props = {
  data: AccessView;
  busy: boolean;
  simulateFailure: boolean;
  onManage: (args: ManageArgs) => Promise<boolean>;
};

function statusExplanation(req: AccessRequest, friday: boolean): string {
  if (req.retry_blocked) return req.retry_blocked;
  switch (req.status) {
    case "pending":
      return req.timing === "now" || friday
        ? "Waiting for manager approval. Approving removes these grants immediately."
        : "Waiting for manager approval. Approving schedules removal for Friday.";
    case "scheduled":
      return "Approved and scheduled. Runs when the fictional clock steps to Friday.";
    case "partial": {
      const done = Math.max(0, req.grants.length - req.failed.length);
      return `${done} of ${req.grants.length} permissions removed. Retry only the ${req.failed.length} that failed.`;
    }
    case "applied":
      return "All listed grants were removed.";
    case "rejected":
      return "Rejected by a manager. No access was changed by this request.";
    case "cancelled":
      return "Cancelled before taking effect. No access was changed.";
    case "undone":
      return "Previously removed access was restored.";
  }
}

function RequestCard({
  req,
  data,
  busy,
  simulateFailure,
  onManage,
}: {
  req: AccessRequest;
  data: AccessView;
  busy: boolean;
  simulateFailure: boolean;
  onManage: Props["onManage"];
}) {
  const person = findPerson(data.people, req.person);
  const personName = person?.name ?? req.person;
  const info = STATUS_INFO[req.status];
  const stale = req.status === "pending" && person !== undefined && person.version !== req.version;
  const hasRemoved =
    req.done !== undefined ? req.done.length > 0 : req.grants.length > req.failed.length;
  const canUndo =
    data.can_approve &&
    (req.status === "applied" || (req.status === "partial" && hasRemoved)) &&
    (req.after == null || person === undefined || person.version === req.after);

  return (
    <article className={`access-req is-${info.tone}`} data-testid={`access-request-${req.id}`}>
      <div className="access-req-head">
        <div>
          <strong>{personName}</strong>
          <small className="access-mono">{req.id}</small>
        </div>
        <span className={`access-pill is-${info.tone}`}>{info.label}</span>
      </div>

      <div className="access-req-meta">
        <span>
          By {roleLabel(req.by)} ({sourceLabel(req.source)})
        </span>
        <span>Timing: {timingLabel(req.timing)}</span>
        <span>Prepared on v{req.version}</span>
      </div>

      {stale && (
        <p className="access-stale">
          <AlertTriangle aria-hidden="true" />
          <span>
            Record changed since this request was prepared (v{req.version} → v{person.version}).
          </span>
        </p>
      )}

      <ul className="access-req-grants">
        {req.grants.map((grantId) => {
          const grant = findGrant(data.people, req.person, grantId);
          const failed = req.status === "partial" && req.failed.includes(grantId);
          const succeededInPartial = req.status === "partial" && !failed;
          return (
            <li
              key={grantId}
              className={failed ? "access-req-grant is-failed" : "access-req-grant"}
            >
              <div className="access-req-grant-head">
                <strong>{grant ? grant.system : grantId}</strong>
                {grant && <span className="access-pill">{grant.permission}</span>}
                {grant && <span className="access-pill">{viaLabel(grant.via)}</span>}
                {grant?.unusual && <span className="access-pill is-warn">Unusual</span>}
                {failed && <span className="access-pill is-risk">Failed — still active</span>}
                {succeededInPartial && <span className="access-pill is-good">Removed</span>}
                {req.status !== "partial" && grant && (
                  <span className={grant.active ? "access-pill is-muted" : "access-pill is-good"}>
                    {grant.active ? "Currently active" : "Removed"}
                  </span>
                )}
              </div>
              {grant?.unusual && (
                <p className="access-req-note">
                  <strong>Unusual:</strong> {grant.unusual}
                </p>
              )}
              {grant && (
                <p className="access-req-note">
                  <strong>Consequence:</strong> {grant.impact}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <p className="access-req-status">
        {req.status === "scheduled" && <Clock aria-hidden="true" />}
        <span>{statusExplanation(req, data.now.startsWith("Friday"))}</span>
      </p>

      {req.status === "pending" && data.can_approve && simulateFailure && (
        <p className="access-sim-note">
          Simulated failure is on
          {req.timing === "now" || data.now.startsWith("Friday")
            ? " — approving will leave a grant failed to demonstrate retry."
            : " — it will trigger when scheduled changes run on Friday."}
        </p>
      )}

      <div className="access-actions">
        {req.status === "pending" && data.can_approve && (
          <>
            <button
              type="button"
              className="primary"
              data-testid={`access-approve-${req.id}`}
              aria-label={`Approve request ${req.id} for ${personName}`}
              disabled={busy}
              onClick={() =>
                void onManage({
                  action: "approve",
                  request: req.id,
                  ...(simulateFailure ? { simulate_failure: true } : {}),
                })
              }
            >
              <Check aria-hidden="true" />
              Approve
            </button>
            <button
              type="button"
              data-testid={`access-reject-${req.id}`}
              aria-label={`Reject request ${req.id} for ${personName}`}
              disabled={busy}
              onClick={() => void onManage({ action: "reject", request: req.id })}
            >
              <X aria-hidden="true" />
              Reject
            </button>
          </>
        )}

        {req.status === "pending" && data.role === "operator" && data.can_request && (
          <button
            type="button"
            data-testid={`access-cancel-${req.id}`}
            aria-label={`Cancel request ${req.id} for ${personName}`}
            disabled={busy}
            onClick={() => void onManage({ action: "cancel", request: req.id })}
          >
            <RotateCcw aria-hidden="true" />
            Cancel request
          </button>
        )}

        {req.status === "scheduled" && data.can_approve && (
          <button
            type="button"
            data-testid={`access-reject-${req.id}`}
            aria-label={`Reject scheduled request ${req.id} for ${personName}`}
            disabled={busy}
            onClick={() => void onManage({ action: "reject", request: req.id })}
          >
            <X aria-hidden="true" />
            Reject
          </button>
        )}

        {req.status === "partial" && !req.retry_blocked && data.can_approve && (
          <button
            type="button"
            className="primary"
            data-testid={`access-retry-${req.id}`}
            aria-label={`Retry failed grants for ${personName} (${req.id})`}
            disabled={busy}
            onClick={() => void onManage({ action: "retry", request: req.id })}
          >
            <RefreshCw aria-hidden="true" />
            Retry failed grants ({req.failed.length})
          </button>
        )}

        {canUndo && (
          <button
            type="button"
            data-testid={`access-undo-${req.id}`}
            aria-label={`Undo request ${req.id} for ${personName}`}
            disabled={busy}
            onClick={() => void onManage({ action: "undo", request: req.id })}
          >
            <Undo2 aria-hidden="true" />
            Undo
          </button>
        )}
      </div>
    </article>
  );
}

export function AccessRequests({ data, busy, simulateFailure, onManage }: Props) {
  const ordered = [...data.requests].reverse();
  const actionable = ordered.filter((req) => isActionableStatus(req.status));
  const resolved = ordered.filter((req) => !isActionableStatus(req.status));

  return (
    <section className="card access-panel" data-testid="access-requests">
      <div className="access-panel-head">
        <h2>Access requests</h2>
        <small aria-live="polite">
          {actionable.length} active · {resolved.length} past
        </small>
      </div>

      {data.requests.length === 0 ? (
        <p className="access-hint">
          {data.role === "employee"
            ? "No requests are visible for your account."
            : data.role === "operator"
              ? "No requests yet. Choose the permissions you want a manager to review."
              : "No requests waiting yet. Switch to Operator to prepare a removal request."}
        </p>
      ) : (
        <>
          {actionable.length > 0 && (
            <div className="access-req-group">
              <h3>Needs attention</h3>
              {actionable.map((req) => (
                <RequestCard
                  key={req.id}
                  req={req}
                  data={data}
                  busy={busy}
                  simulateFailure={simulateFailure}
                  onManage={onManage}
                />
              ))}
            </div>
          )}

          {resolved.length > 0 && (
            <div className="access-req-group">
              <h3>Completed &amp; past</h3>
              {resolved.map((req) => (
                <RequestCard
                  key={req.id}
                  req={req}
                  data={data}
                  busy={busy}
                  simulateFailure={simulateFailure}
                  onManage={onManage}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
