import { createComponentImplementation } from "@a2ui/react";
import { Prose } from "./Prose";
import { blockProps } from "./shared";

/** Prose. The text is parsed into nodes (lib/note.ts) and never set as HTML. */
export const note = createComponentImplementation(
  { name: "Note", schema: blockProps },
  ({ props }) => {
    if (!props.text.trim()) {
      return <section className="card note empty-note">Empty note</section>;
    }
    return (
      <section className="card note">
        <Prose text={props.text} />
      </section>
    );
  },
);
