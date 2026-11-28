import type { CSSProperties } from "react";
import type { Kind } from "./rpc";

export const KIND_ORDER: readonly Kind[] = [
  "EMAIL",
  "PHONE",
  "RRN",
  "BIZNO",
  "CARD",
  "ACCOUNT",
  "PASSPORT",
  "IP",
  "DICTIONARY",
];

export const KIND_LABELS: Record<Kind, string> = {
  EMAIL: "이메일",
  PHONE: "전화번호",
  RRN: "주민등록번호",
  BIZNO: "사업자등록번호",
  CARD: "카드번호",
  ACCOUNT: "계좌번호",
  PASSPORT: "여권번호",
  IP: "IP 주소",
  DICTIONARY: "사전 단어",
};

export type Tone = Kind | "restored" | "warning";

export function toneStyle(tone: Tone | null | undefined): CSSProperties {
  const name = (tone ?? "restored").toLowerCase();
  return { "--kind": `var(--kind-${name})` } as CSSProperties;
}

export function countKinds(kinds: Iterable<Kind>): [Kind, number][] {
  const counts = new Map<Kind, number>();
  for (const kind of kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return KIND_ORDER.filter((kind) => counts.has(kind)).map((kind) => [kind, counts.get(kind)!]);
}
