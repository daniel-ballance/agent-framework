import { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  MessageCircle,
  Send,
  ShieldAlert,
  User,
  Users,
} from "lucide-react";
import {
  grantRequestTags,
  groupGrantsByPath,
  isDirectVia,
  summarizePerson,
  timingLabel,
  viaLabel,
  type AccessView,
  type Grant,
  type Person,
  type RequestTiming,
} from "../lib/access";

type SubmitArgs = {
  person: string;
  version: number;
  grants: string[];
  timing: RequestTiming;
};

type Props = {
  person: Person;
  data: AccessView;
  agentEnabled: boolean;
  busy: boolean;
  onAsk: () => void;
  onSubmitRequest: (args: SubmitArgs) => Promise<boolean>;
};

function GrantMeta({
  grant,
  personId,
  data,
  includePermission = true,
}: {
  grant: Grant;
  personId: string;
  data: AccessView;
  includePermission?: boolean;
}) {
  const direct = isDirectVia(grant.via);
  const tags = grantRequestTags(personId, grant.id, data.requests);
  return (
    <div className="access-grant-meta">
      {includePermission && <span className="access-pill">{grant.permission}</span>}
      <span className={direct ? "access-pill is-direct" : "access-pill is-group"}>
        {direct ? <User aria-hidden="true" /> : <Users aria-hidden="true" />}
        {viaLabel(grant.via)}
      </span>
      <span className={grant.active ? "access-pill is-good" : "access-pill is-muted"}>
        {grant.active ? "Active" : "Removed"}
      </span>
      {tags.map((tag) => (
        <span key={`${tag.requestId}-${tag.label}`} className={`access-pill is-${tag.tone}`}>
          {tag.label}
        </span>
      ))}
    </div>
  );
}

function GrantBody({ grant }: { grant: Grant }) {
  return (
    <>
      {grant.unusual && (
        <p className="access-unusual">
          <AlertTriangle aria-hidden="true" />
          <span>
            <strong>Unusual:</strong> {grant.unusual}
          </span>
        </p>
      )}
      <p className="access-impact">
        <strong>Impact if removed:</strong> {grant.impact}
      </p>
    </>
  );
}

export function AccessDetail({ person, data, agentEnabled, busy, onAsk, onSubmitRequest }: Props) {
  const baseId = useId();
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const atFriday = data.now.startsWith("Friday");
  const [timing, setTiming] = useState<RequestTiming>(atFriday ? "now" : "friday");
  const [reviewing, setReviewing] = useState(false);
  const [validationError, setValidationError] = useState("");
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);

  const activeGrants = person.grants.filter((grant) => grant.active);
  const removedGrants = person.grants.filter((grant) => !grant.active);
  const activeIdSet = new Set(activeGrants.map((grant) => grant.id));
  const selectedIds = draftIds.filter((id) => activeIdSet.has(id));
  const selectedGrants = activeGrants.filter((grant) => selectedIds.includes(grant.id));
  const activeUnusualIds = activeGrants
    .filter((grant) => grant.unusual !== null)
    .map((grant) => grant.id);
  const paths = groupGrantsByPath(person.grants);
  const stats = summarizePerson(person, data.requests);
  const openRequest = data.requests.find(
    (req) =>
      !req.retry_blocked &&
      req.person === person.id &&
      (req.status === "pending" || req.status === "scheduled" || req.status === "partial"),
  );
  const isReviewOpen = data.can_request && reviewing && selectedGrants.length > 0;

  useEffect(() => {
    if (isReviewOpen) {
      reviewHeadingRef.current?.focus();
    }
  }, [isReviewOpen]);

  function toggleGrant(grantId: string) {
    setValidationError("");
    setDraftIds((prev) =>
      prev.includes(grantId) ? prev.filter((id) => id !== grantId) : [...prev, grantId],
    );
  }

  function openReview() {
    if (selectedIds.length === 0) {
      setValidationError("Select at least one active grant to remove before reviewing.");
      return;
    }
    setValidationError("");
    setReviewing(true);
  }

  async function submitRequest() {
    if (selectedIds.length === 0) {
      setReviewing(false);
      setValidationError("Select at least one active grant to remove.");
      return;
    }
    const ok = await onSubmitRequest({
      person: person.id,
      version: person.version,
      grants: selectedIds,
      timing,
    });
    if (ok) {
      setDraftIds([]);
      setReviewing(false);
      setValidationError("");
    }
  }

  return (
    <section
      className="card access-detail"
      id="access-person-detail"
      data-testid="access-person-detail"
      tabIndex={-1}
    >
      <div className="access-detail-head">
        <div>
          <h2>{person.name}</h2>
          <p className="access-subline">
            <span>{person.job}</span>
            {person.departure ? (
              <span className="access-pill is-warn">
                <CalendarClock aria-hidden="true" />
                Leaves {person.departure}
              </span>
            ) : (
              <span className="access-pill is-muted">Ongoing role</span>
            )}
            <small>Record v{person.version}</small>
          </p>
        </div>
        {agentEnabled && (
          <button
            type="button"
            className="access-ask-btn"
            data-testid="access-ask-assistant"
            onClick={onAsk}
          >
            <MessageCircle aria-hidden="true" />
            Ask assistant about {person.name}
          </button>
        )}
      </div>

      <div className="access-stats" aria-live="polite">
        <span className="access-pill is-good">{stats.active} active</span>
        {stats.unusualActive > 0 && (
          <span className="access-pill is-warn">
            <AlertTriangle aria-hidden="true" />
            {stats.unusualActive} unusual
          </span>
        )}
        {stats.removed > 0 && <span className="access-pill is-muted">{stats.removed} removed</span>}
        {stats.openRequests > 0 && (
          <span className="access-pill is-info">{stats.openRequests} open</span>
        )}
      </div>

      <div className="access-relationships" data-testid="access-relationships">
        <h3>How {person.name} gets access</h3>
        <p className="access-hint">
          Direct grants are assigned to {person.name} individually; group grants come from team
          memberships.
        </p>
        <ul className="access-path-list">
          {paths.map((path) => (
            <li
              key={path.key}
              className={path.unusualCount > 0 ? "access-path is-flagged" : "access-path"}
            >
              <div className="access-path-head">
                {path.direct ? <User aria-hidden="true" /> : <Users aria-hidden="true" />}
                <strong>{path.direct ? "Direct grants" : `Group: ${path.label}`}</strong>
                <small>
                  {path.activeCount} active of {path.grants.length}
                </small>
                {path.unusualCount > 0 && (
                  <span className="access-pill is-warn">{path.unusualCount} unusual</span>
                )}
              </div>
              <p className="access-path-systems">
                {path.grants
                  .map(
                    (grant) =>
                      `${grant.system} (${grant.permission}${grant.active ? "" : " · removed"})`,
                  )
                  .join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      </div>

      <div className="access-grants" data-testid="access-grants">
        <div className="access-section-head">
          <h3>Permissions</h3>
          {data.can_request && !openRequest && activeGrants.length > 0 && !isReviewOpen && (
            <div className="access-quick-select">
              {activeUnusualIds.length > 0 && (
                <button
                  type="button"
                  data-testid="access-select-unusual"
                  disabled={busy}
                  onClick={() => {
                    setValidationError("");
                    setDraftIds(activeUnusualIds);
                  }}
                >
                  Select unusual ({activeUnusualIds.length})
                </button>
              )}
              <button
                type="button"
                data-testid="access-select-all"
                disabled={busy}
                onClick={() => {
                  setValidationError("");
                  setDraftIds(activeGrants.map((grant) => grant.id));
                }}
              >
                Select all active ({activeGrants.length})
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  data-testid="access-clear-selection"
                  disabled={busy}
                  onClick={() => {
                    setValidationError("");
                    setDraftIds([]);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>

        {data.role === "operator" && !data.can_request && (
          <div className="access-banner is-risk" role="status">
            <ShieldAlert aria-hidden="true" />
            <div>
              <strong>Operator request authority is suspended</strong>
              <p>
                A manager revoked permission to submit new access changes. You can still review
                current access and history until authority is restored.
              </p>
            </div>
          </div>
        )}

        {data.role === "manager" && !data.can_request && (
          <p className="access-hint">
            An operator prepares the request. As manager, you decide whether it goes ahead.
          </p>
        )}

        {data.role === "employee" && (
          <p className="access-hint">
            Read-only view of your own access. If a permission looks unexpected, ask an operator or
            manager to review it.
          </p>
        )}

        {data.role === "operator" && data.can_request && openRequest && (
          <p className="access-stale" role="status">
            <AlertTriangle aria-hidden="true" />
            <span>
              {person.name} already has an open request ({openRequest.id} · {openRequest.status}).
              Finish or cancel it before preparing another.
            </span>
          </p>
        )}

        {data.can_request && !openRequest ? (
          activeGrants.length > 0 ? (
            <form
              className="access-request-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!isReviewOpen) openReview();
              }}
            >
              <fieldset className="access-fieldset">
                <legend>Active grants — choose any to include in a removal request</legend>
                <div className="access-grant-grid">
                  {activeGrants.map((grant) => {
                    const inputId = `${baseId}-grant-${grant.id}`;
                    const checked = selectedIds.includes(grant.id);
                    return (
                      <div
                        key={grant.id}
                        data-testid={`access-grant-${grant.id}`}
                        className={[
                          "access-grant",
                          grant.unusual ? "is-unusual" : "",
                          checked ? "is-checked" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        <div className="access-grant-top">
                          <div className="access-check-row">
                            <input
                              type="checkbox"
                              id={inputId}
                              name="grants"
                              value={grant.id}
                              data-testid={`access-grant-checkbox-${grant.id}`}
                              checked={checked}
                              disabled={busy || isReviewOpen}
                              onChange={() => toggleGrant(grant.id)}
                            />
                            <label htmlFor={inputId} className="access-grant-name">
                              {grant.system}
                              <span className="access-grant-perm"> — {grant.permission}</span>
                            </label>
                          </div>
                          <GrantMeta
                            grant={grant}
                            personId={person.id}
                            data={data}
                            includePermission={false}
                          />
                        </div>
                        <GrantBody grant={grant} />
                      </div>
                    );
                  })}
                </div>
              </fieldset>

              {!isReviewOpen ? (
                <div className="access-builder">
                  <fieldset className="access-timing">
                    <legend>When should removal take effect?</legend>
                    <div className="access-radio-group">
                      <div className="access-radio-option">
                        <input
                          type="radio"
                          id={`${baseId}-timing-now`}
                          name="timing"
                          value="now"
                          data-testid="access-timing-now"
                          checked={timing === "now"}
                          disabled={busy}
                          onChange={() => setTiming("now")}
                        />
                        <label htmlFor={`${baseId}-timing-now`}>
                          <strong>Now</strong>
                          <small>Remove as soon as a manager approves</small>
                        </label>
                      </div>
                      <div className="access-radio-option">
                        <input
                          type="radio"
                          id={`${baseId}-timing-friday`}
                          name="timing"
                          value="friday"
                          data-testid="access-timing-friday"
                          checked={timing === "friday"}
                          disabled={busy || atFriday}
                          onChange={() => setTiming("friday")}
                        />
                        <label htmlFor={`${baseId}-timing-friday`}>
                          <strong>On Friday</strong>
                          <small>
                            {atFriday
                              ? "The clock is already at Friday."
                              : "Remove at 17:00 on Friday, after approval."}
                          </small>
                        </label>
                      </div>
                    </div>
                  </fieldset>

                  {validationError && (
                    <p role="alert" className="access-inline-alert">
                      {validationError}
                    </p>
                  )}

                  <div className="access-actions">
                    <button
                      type="submit"
                      className="primary"
                      data-testid="access-review-request"
                      disabled={busy}
                    >
                      Review request
                      {selectedIds.length > 0
                        ? ` (${selectedIds.length} ${selectedIds.length === 1 ? "grant" : "grants"})`
                        : ""}
                    </button>
                    <small>Nothing changes until a manager reviews and approves.</small>
                  </div>
                </div>
              ) : (
                <section className="access-review" data-testid="access-review-panel">
                  <h3 ref={reviewHeadingRef} tabIndex={-1}>
                    Review request before sending
                  </h3>
                  <p>
                    Removing{" "}
                    <strong>
                      {selectedGrants.length} {selectedGrants.length === 1 ? "grant" : "grants"}
                    </strong>{" "}
                    for <strong>{person.name}</strong> (record v{person.version}) ·{" "}
                    <strong>{timingLabel(timing)}</strong>.
                  </p>
                  <ul className="access-review-list">
                    {selectedGrants.map((grant) => (
                      <li key={grant.id}>
                        <div className="access-review-item-head">
                          <strong>{grant.system}</strong>
                          <span className="access-pill">{grant.permission}</span>
                          <span className="access-pill">{viaLabel(grant.via)}</span>
                          {grant.unusual && <span className="access-pill is-warn">Unusual</span>}
                        </div>
                        <p className="access-impact">
                          <strong>Impact if removed:</strong> {grant.impact}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="access-hint">
                    A manager will review the request. Sending it leaves access unchanged.
                  </p>
                  <div className="access-actions">
                    <button
                      type="button"
                      className="primary"
                      data-testid="access-submit-request"
                      disabled={busy}
                      onClick={() => void submitRequest()}
                    >
                      <Send aria-hidden="true" />
                      Send request for approval
                    </button>
                    <button
                      type="button"
                      data-testid="access-edit-selection"
                      disabled={busy}
                      onClick={() => setReviewing(false)}
                    >
                      Edit selection
                    </button>
                  </div>
                </section>
              )}
            </form>
          ) : (
            <p className="access-empty">
              <CheckCircle2 aria-hidden="true" />
              No active grants remain for {person.name}.
            </p>
          )
        ) : (
          <ul className="access-grant-list">
            {activeGrants.map((grant) => (
              <li
                key={grant.id}
                data-testid={`access-grant-${grant.id}`}
                className={grant.unusual ? "access-grant is-unusual" : "access-grant"}
              >
                <div className="access-grant-top">
                  <strong className="access-grant-name">{grant.system}</strong>
                  <GrantMeta grant={grant} personId={person.id} data={data} />
                </div>
                <GrantBody grant={grant} />
              </li>
            ))}
            {activeGrants.length === 0 && (
              <li className="access-empty">No active grants for {person.name}.</li>
            )}
          </ul>
        )}

        {removedGrants.length > 0 && (
          <div className="access-removed">
            <h4>Removed access ({removedGrants.length})</h4>
            <ul className="access-grant-list">
              {removedGrants.map((grant) => (
                <li
                  key={grant.id}
                  data-testid={`access-grant-${grant.id}`}
                  className="access-grant is-removed"
                >
                  <div className="access-grant-top">
                    <strong className="access-grant-name">{grant.system}</strong>
                    <GrantMeta grant={grant} personId={person.id} data={data} />
                  </div>
                  <GrantBody grant={grant} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
