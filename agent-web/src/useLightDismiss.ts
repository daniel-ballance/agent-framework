import { useRef, type DialogHTMLAttributes } from "react";

// Support browsers that do not implement the native closedby attribute yet.
export function useLightDismiss(busy = false): DialogHTMLAttributes<HTMLDialogElement> {
  const pressedOutside = useRef(false);
  function isOutside(e: React.PointerEvent<HTMLDialogElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  }

  return {
    closedby: busy ? "none" : "any",
    onPointerDown(e) {
      pressedOutside.current = !("closedBy" in HTMLDialogElement.prototype) && isOutside(e);
    },
    onPointerUp(e) {
      if (pressedOutside.current && !busy && isOutside(e)) e.currentTarget.close();
      pressedOutside.current = false;
    },
  };
}
