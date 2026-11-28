import type { Span } from "./rpc";

/** veilkit's restorable token, `[[veilkit:<keyset_id>:<ordinal>]]`. Matches the sidecar's nine-digit ordinal limit. */
const TOKEN = /\[\[veilkit:([0-9a-f]{32}):([1-9][0-9]{0,8})\]\]/g;

export type Token = Span & { keysetId: string; ordinal: number };

export function findTokens(text: string): Token[] {
  return Array.from(text.matchAll(TOKEN), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
    keysetId: match[1]!,
    ordinal: Number(match[2]),
  }));
}

export function shortId(keysetId: string): string {
  return `${keysetId.slice(0, 4)}…${keysetId.slice(-4)}`;
}
