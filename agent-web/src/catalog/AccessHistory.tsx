import { Bot, History, User } from "lucide-react";
import { findPerson, roleLabel, sourceLabel, type AccessView } from "../lib/access";

export function AccessHistory({ data }: { data: AccessView }) {
  const events = [...data.history].reverse();

  return (
    <section className="card access-panel" data-testid="access-history">
      <div className="access-panel-head">
        <h2>
          <History aria-hidden="true" />
          Activity history
        </h2>
        <small aria-live="polite">
          {events.length} {events.length === 1 ? "event" : "events"}
        </small>
      </div>

      {events.length === 0 ? (
        <p className="access-hint">
          No recorded actions yet. Every request, decision, clock step and recovery action is
          attributed here with before-and-after changes.
        </p>
      ) : (
        <ol className="access-history-list">
          {events.map((event, index) => {
            const person = event.person ? findPerson(data.people, event.person) : undefined;
            return (
              <li
                key={`${event.at}-${event.actor}-${event.request ?? ""}-${index}`}
                className="access-history-item"
                data-testid="access-history-item"
              >
                <div className="access-history-meta">
                  <span className="access-pill">{roleLabel(event.actor)}</span>
                  <span
                    className={
                      event.source === "agent" ? "access-pill is-agent" : "access-pill is-muted"
                    }
                  >
                    {event.source === "agent" ? (
                      <Bot aria-hidden="true" />
                    ) : (
                      <User aria-hidden="true" />
                    )}
                    {sourceLabel(event.source)}
                  </span>
                  {person && <small>{person.name}</small>}
                  {!person && event.person && <small>{event.person}</small>}
                  {event.request && <small className="access-mono">{event.request}</small>}
                  <small className="access-history-time">{event.at}</small>
                </div>
                <p className="access-history-text">{event.text}</p>
                {event.changes.length > 0 && (
                  <ul className="access-changes">
                    {event.changes.map((change, changeIndex) => (
                      <li key={`${changeIndex}-${change}`}>{change}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
