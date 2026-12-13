import type { ComponentProps } from "react";
import { pageUrl } from "./lib/routes";

export function PageLink({
  group,
  page = 0,
  navigate,
  ...props
}: Omit<ComponentProps<"a">, "href" | "onClick"> & {
  group: string | null;
  page?: number;
  navigate: () => void;
}) {
  return (
    <a
      {...props}
      href={pageUrl(group, page)}
      onClick={(e) => {
        if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        navigate();
      }}
    />
  );
}
