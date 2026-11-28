import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type PaneProps = {
  title: string;
  titleId?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function Pane({ title, titleId, meta, actions, footer, children, className }: PaneProps) {
  return (
    <section aria-labelledby={titleId} className={cn("flex min-h-0 min-w-0 flex-col bg-card", className)}>
      <header className="workspace-toolbar flex items-center gap-3 px-4">
        <h2 id={titleId} className="text-body font-semibold">
          {title}
        </h2>
        {meta && <div className="min-w-0 truncate text-meta text-muted-foreground">{meta}</div>}
        {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      <div className="relative min-h-0 flex-1">{children}</div>
      {footer && (
        <footer className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-t border-workspace-divider px-4 py-2.5">
          {footer}
        </footer>
      )}
    </section>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-muted-foreground">
      <div className="max-w-sm space-y-1">{children}</div>
    </div>
  );
}
