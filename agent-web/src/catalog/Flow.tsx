import { createComponentImplementation } from "@a2ui/react";
import { z } from "zod";
import { blockProps } from "./shared";

/** Mirrors agent_core.domain.flows.Flow. */
export const flow = z.object({
  title: z.string(),
  caption: z.string(),
  tracks: z.array(
    z.object({
      label: z.string(),
      tone: z.string(),
      steps: z.array(z.object({ title: z.string(), detail: z.string(), where: z.string() })),
    }),
  ),
});

/**
 * A diagram made of ordered lists, so it reads sensibly without styles and to
 * a screen reader. The connectors between steps are drawn in CSS.
 */
export const flowBlock = createComponentImplementation(
  { name: "Flow", schema: blockProps },
  ({ props }) => {
    const { title, caption, tracks } = flow.parse(props.data);
    return (
      <section className="card flow">
        <h2>{title}</h2>
        <p className="flow-caption">{caption}</p>
        <div className="flow-tracks">
          {tracks.map((track) => (
            <section key={track.label} className={"flow-track tone-" + track.tone}>
              <h3>{track.label}</h3>
              <ol>
                {track.steps.map((step) => (
                  <li key={step.title}>
                    <strong>{step.title}</strong>
                    <span>{step.detail}</span>
                    {step.where && <code>{step.where}</code>}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </section>
    );
  },
);
