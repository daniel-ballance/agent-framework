import { useEffect, useRef } from "react";
import { Archive, Copy, Download, Ellipsis, Pencil } from "lucide-react";
import type { Group } from "./lib/console";
import { exportGroup } from "./lib/files";
import "./styles/actions.css";

export function GroupActions({
  group,
  locked,
  archive,
  edit,
}: {
  group: Group;
  locked: boolean;
  archive: () => void;
  edit: (group: Group, replace?: string) => void;
}) {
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
        if (e.key === "Escape") close();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          e.currentTarget.open = false;
      }}
    >
      <summary aria-label="Page group actions">
        <Ellipsis />
      </summary>
      <div>
        {locked ? (
          <button
            onClick={() => {
              close();
              edit({ ...group, title: group.title + " workbench" });
            }}
          >
            <Copy /> Clone to Workbenches
          </button>
        ) : (
          <>
            <button
              onClick={() => {
                close();
                edit(group, group.title);
              }}
            >
              <Pencil /> Edit workbench
            </button>
            <button
              onClick={() => {
                close();
                exportGroup(group);
              }}
            >
              <Download /> Export JSON
            </button>
            <button
              onClick={() => {
                close();
                archive();
              }}
            >
              <Archive /> Archive workbench
            </button>
          </>
        )}
      </div>
    </details>
  );
}
