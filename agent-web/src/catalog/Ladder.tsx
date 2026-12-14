import { useContext } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { z } from "zod";
import {
  CircleSlash,
  FileCode2,
  FlaskConical,
  Hammer,
  KeyRound,
  TriangleAlert,
} from "lucide-react";
import { AgentLevel, blockProps } from "./shared";

/** Mirrors agent_core.domain.ladder.Rung. */
const rung = z.object({
  number: z.number(),
  name: z.string(),
  summary: z.string(),
  forces: z.string(),
  builds: z.array(z.string()),
  without: z.string(),
  unlocks: z.array(z.string()),
  try_it: z.string(),
  gap: z.string(),
  proof: z.array(z.string()),
  bets: z.array(z.string()),
});
const ladder = z.object({ rungs: z.array(rung) });

/**
 * The four levels of agent involvement. Several rungs get a staircase above
 * them; the rung this console runs at is marked on both.
 */
export const ladderBlock = createComponentImplementation(
  { name: "Ladder", schema: blockProps },
  ({ props }) => {
    const { rungs } = ladder.parse(props.data);
    const current = useContext(AgentLevel);
    return (
      <section className="ladder">
        {rungs.length > 1 && (
          <ol className="card ladder-stairs" aria-label="Levels of agent involvement">
            {rungs.map((item) => (
              <li
                key={item.number}
                className={"level-" + item.number}
                aria-current={item.number === current ? "step" : undefined}
              >
                <b>Level {item.number}</b>
                <span>{item.name}</span>
                {item.number === current && <em>This console</em>}
              </li>
            ))}
          </ol>
        )}
        {rungs.map((item) => (
          <article key={item.number} className={"card rung level-" + item.number}>
            <p className="rung-meta">
              <span className="rung-number">Level {item.number}</span>
              {item.number === current && <span className="rung-here">This console</span>}
            </p>
            <h2>{item.name}</h2>
            <p className="rung-summary">{item.summary}</p>
            <div className="rung-grid">
              <section className="rung-forces">
                <h3>
                  <Hammer aria-hidden="true" />
                  What it forces you to build
                </h3>
                <p>{item.forces}</p>
                <ul>
                  {item.builds.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </section>
              <div className="rung-side">
                <section>
                  <h3>
                    <CircleSlash aria-hidden="true" />
                    Without it
                  </h3>
                  <p>{item.without}</p>
                </section>
                <section>
                  <h3>
                    <KeyRound aria-hidden="true" />
                    Tools at this level
                  </h3>
                  {item.unlocks.length ? (
                    <ul className="chips">
                      {item.unlocks.map((tool) => (
                        <li key={tool}>
                          <code>{tool}</code>
                          {[
                            "replay_behaviour",
                            "review_progress",
                            "browse_contracts",
                            "review_contracts",
                            "decide_renewals",
                            "simulate_purchasing",
                            "describe_application",
                            "run_experiment",
                            "study_step",
                            "manage_access",
                            "switch_access_role",
                            "decide_incident",
                            "undo_incident",
                            "reset_incidents",
                          ].includes(tool)
                            ? " · Person only"
                            : ""}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Nothing. There is no agent at this level.</p>
                  )}
                </section>
                <section>
                  <h3>
                    <FlaskConical aria-hidden="true" />
                    See it here
                  </h3>
                  <p>{item.try_it}</p>
                </section>
              </div>
            </div>
            <section className="rung-gap">
              <h3>
                <TriangleAlert aria-hidden="true" />
                Still missing here
              </h3>
              <p>{item.gap}</p>
            </section>
            <section className="rung-proof">
              <h3>
                <FileCode2 aria-hidden="true" />
                Rests on
              </h3>
              <ul className="chips">
                {item.bets.map((title) => (
                  <li key={title}>{title}</li>
                ))}
                {item.proof.map((path) => (
                  <li key={path}>
                    <code>{path}</code>
                  </li>
                ))}
              </ul>
            </section>
          </article>
        ))}
      </section>
    );
  },
);
