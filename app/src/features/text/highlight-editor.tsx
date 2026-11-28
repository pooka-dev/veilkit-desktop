import { useMemo, useRef, type KeyboardEvent, type UIEvent } from "react";
import type { Span } from "@/lib/rpc";
import { toneStyle, type Tone } from "@/lib/kinds";
import { segment } from "@/lib/segments";

export type Highlight = Span & { tone: Tone };

type HighlightEditorProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  highlights: readonly Highlight[];
  placeholder: string;
  describedBy?: string;
  onSubmit?: () => void;
};

/** A plain textarea over a layer that draws highlights at the same text positions. */
export function HighlightEditor({ id, label, value, onChange, highlights, placeholder, describedBy, onSubmit }: HighlightEditorProps) {
  const backdrop = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => segment(value, highlights), [value, highlights]);

  function syncScroll(event: UIEvent<HTMLTextAreaElement>) {
    if (!backdrop.current) return;
    backdrop.current.scrollTop = event.currentTarget.scrollTop;
    backdrop.current.scrollLeft = event.currentTarget.scrollLeft;
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (onSubmit && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className="absolute inset-0">
      <div ref={backdrop} aria-hidden className="editor-layer pointer-events-none absolute inset-0 overflow-hidden text-transparent">
        {segments.map((part) =>
          part.mark ? (
            <mark key={part.start} className="kind-mark" style={toneStyle(part.mark.tone)}>
              {part.text}
            </mark>
          ) : (
            <span key={part.start}>{part.text}</span>
          ),
        )}
        {value.endsWith("\n") && " "}
      </div>
      <textarea
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={syncScroll}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        className="editor-layer absolute inset-0 resize-none overflow-auto bg-transparent text-foreground caret-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      />
    </div>
  );
}
