import { useEffect, useRef } from "react";
import { Archive, Download, Ellipsis } from "lucide-react";
import type { Group } from "./lib/console";
import { exportGroup } from "./lib/files";
import "./styles/actions.css";

export function GroupActions({ group, archive }: { group: Group; archive: () => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const node = menu.current;
      if (node?.open && !event.composedPath().includes(node)) node.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  function close() {
    const node = menu.current;
    if (node) {
      node.open = false;
      node.querySelector("summary")?.focus();
    }
  }
  return (
    <details
      className="group-actions"
      ref={menu}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          e.currentTarget.open = false;
      }}
    >
      <summary aria-label="Workbench actions">
        <Ellipsis aria-hidden="true" />
      </summary>
      <div>
        <button
          type="button"
          onClick={() => {
            close();
            exportGroup(group);
          }}
        >
          <Download aria-hidden="true" /> Export JSON
        </button>
        <button
          type="button"
          onClick={() => {
            close();
            archive();
          }}
        >
          <Archive aria-hidden="true" /> Archive workbench
        </button>
      </div>
    </details>
  );
}
