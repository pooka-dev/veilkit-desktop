import type { Span } from "./rpc";

export type Segment<T extends Span> = { text: string; start: number; mark?: T };

/** Split text into plain and marked runs. Marks that overlap an earlier mark or leave the text are skipped. */
export function segment<T extends Span>(text: string, marks: readonly T[]): Segment<T>[] {
  const ordered = [...marks].sort((a, b) => a.start - b.start || a.end - b.end);
  const segments: Segment<T>[] = [];
  let cursor = 0;
  for (const mark of ordered) {
    if (mark.start < cursor || mark.end > text.length || mark.end <= mark.start) continue;
    if (mark.start > cursor) segments.push({ text: text.slice(cursor, mark.start), start: cursor });
    segments.push({ text: text.slice(mark.start, mark.end), start: mark.start, mark });
    cursor = mark.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), start: cursor });
  return segments;
}
