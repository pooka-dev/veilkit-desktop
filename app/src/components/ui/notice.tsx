import type { ReactNode } from "react";
import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleX };
const TONES = {
  info: "text-muted-foreground",
  success: "text-status-success",
  warning: "text-status-warning",
  danger: "text-status-danger",
};

type NoticeProps = { tone: keyof typeof ICONS; children: ReactNode; className?: string };

/** One line of status text with an icon; color is never the only signal. */
export function Notice({ tone, children, className }: NoticeProps) {
  const Icon = ICONS[tone];
  return (
    <p className={cn("flex items-start gap-1.5 text-meta", TONES[tone], className)}>
      <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
