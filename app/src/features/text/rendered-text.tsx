import { useMemo } from "react";
import { TriangleAlert } from "lucide-react";
import { KIND_LABELS, countKinds, toneStyle } from "@/lib/kinds";
import type { Kind, MaskSpan, RestoreResult, Span } from "@/lib/rpc";
import { segment } from "@/lib/segments";
import { shortId } from "@/lib/tokens";

export function MaskedText({ text, spans, view }: { text: string; spans: MaskSpan[]; view: "chips" | "raw" }) {
  const segments = useMemo(() => segment(text, spans), [text, spans]);
  return segments.map((part) => {
    if (!part.mark) return <span key={part.start}>{part.text}</span>;
    const { kind, ordinal } = part.mark;
    if (view === "raw") {
      return (
        <span key={part.start} className="kind-text raw-token-view" style={toneStyle(kind)}>
          {part.text}
        </span>
      );
    }
    return (
      <span
        key={part.start}
        className="kind-chip"
        style={toneStyle(kind)}
        data-label={`${kind ?? "토큰"} ${ordinal}`}
        title={part.text}
      >
        <span className="raw-token">{part.text}</span>
      </span>
    );
  });
}

type RestoreMark = Span & { warning: boolean; title: string; kind: Kind | null };

export function RestoredText({ result, kindOf }: { result: RestoreResult; kindOf: (keysetId: string, ordinal: number) => Kind | null }) {
  const segments = useMemo(() => {
    const marks: RestoreMark[] = [
      ...result.restored.map((span) => {
        const kind = kindOf(span.keyset_id, span.ordinal);
        const label = kind ? KIND_LABELS[kind] : "복원한 값";
        return { ...span, kind, warning: false, title: `${label} · 키셋 ${shortId(span.keyset_id)} · ${span.ordinal}번` };
      }),
      ...result.unresolved.map((span) => ({
        ...span,
        kind: null,
        warning: true,
        title: span.reason === "ordinal_missing" ? "키셋에 없는 번호입니다" : "저장소에서 이 키셋을 찾거나 읽지 못했습니다",
      })),
      ...result.malformed.map((span) => ({ ...span, kind: null, warning: true, title: "토큰 형식이 깨져 복원하지 않았습니다" })),
    ];
    return segment(result.text, marks);
  }, [result, kindOf]);

  return segments.map((part) => {
    if (!part.mark) return <span key={part.start}>{part.text}</span>;
    const { warning, title, kind } = part.mark;
    return (
      <span key={part.start} className="kind-text" style={toneStyle(warning ? "warning" : kind)} title={title}>
        {warning && <TriangleAlert aria-label={title} className="mr-0.5 inline size-3.5 align-[-2px] text-status-warning" />}
        {part.text}
      </span>
    );
  });
}

export function KindSummary({ kinds, label }: { kinds: Kind[]; label: string }) {
  const counts = countKinds(kinds);
  if (!counts.length) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1">
      {counts.map(([kind, count]) => (
        <li key={kind}>
          <span className="kind-badge" style={toneStyle(kind)} title={KIND_LABELS[kind]}>
            <span aria-hidden>{kind}</span>
            <span className="sr-only">{KIND_LABELS[kind]}</span> {count}
          </span>
        </li>
      ))}
    </ul>
  );
}
