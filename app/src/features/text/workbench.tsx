import type { ReactNode } from "react";

/** Input and output side by side when the main area is at least 48rem wide, stacked otherwise. */
export function Workbench({ children }: { children: ReactNode }) {
  return (
    <div className="@container h-full min-h-0">
      <div className="grid h-full min-h-0 grid-rows-2 @3xl:grid-cols-2 @3xl:grid-rows-1">{children}</div>
    </div>
  );
}

export const INPUT_PANE = "border-b border-workspace-divider @3xl:border-r @3xl:border-b-0";
