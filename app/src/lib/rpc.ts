import { invoke } from "@tauri-apps/api/core";

export type Kind = "EMAIL" | "RRN" | "BIZNO" | "CARD" | "PHONE" | "ACCOUNT" | "PASSPORT" | "IP" | "DICTIONARY";

/** Offsets are UTF-16 code units, so they slice JavaScript strings directly. */
export type Span = { start: number; end: number };
export type Match = Span & { kind: Kind };
export type MaskSpan = Span & { ordinal: number; kind: Kind | null };
/** `verified` is whether restoring only this keyset gives the input back; null when nothing was masked. */
export type MaskResult = { text: string; keyset_id: string | null; spans: MaskSpan[]; verified: boolean | null };
export type RestoredSpan = Span & { keyset_id: string; ordinal: number };
export type UnresolvedSpan = RestoredSpan & {
  reason: "ordinal_missing" | "keyset_missing" | "keyset_unreadable";
};
export type KeysetStatus = { id: string; status: "found" | "missing" | "unreadable" };
export type RestoreResult = {
  text: string;
  keysets: KeysetStatus[];
  restored: RestoredSpan[];
  unresolved: UnresolvedSpan[];
  malformed: Span[];
};
export type Capabilities = {
  veilkit: string;
  python: string;
  store_open: boolean;
  limits: { text_chars: number; file_bytes: number };
  formats: Record<"text" | "docx" | "hwpx" | "xlsx" | "xlsx_umya" | "csv" | "markdown" | "image", boolean> & { pdf?: boolean };
  features: Record<"encryption" | "dictionary" | "korean_polish" | "rocksdb", boolean> & { file_payload_only?: boolean };
};
export type AppStatus = {
  state: "idle" | "starting" | "ready" | "failed";
  error: AppError | null;
  store_path: string;
  key_source: "keychain" | "ephemeral";
};
export type AppError = { code: string; message: string };

export type MaskInput = { text: string; dictionary?: readonly string[]; korean_finance?: boolean };

type Methods = {
  capabilities: { params: Record<string, never>; result: Capabilities };
  detect: { params: MaskInput; result: { matches: Match[] } };
  mask_text: { params: MaskInput; result: MaskResult };
  restore_text: { params: { text: string }; result: RestoreResult };
};

export function toAppError(error: unknown): AppError {
  if (typeof error === "object" && error !== null && typeof (error as AppError).code === "string") {
    return error as AppError;
  }
  if (!("__TAURI_INTERNALS__" in window)) return { code: "NOT_IN_APP", message: "" };
  // Tauri reports argument and permission failures as plain strings.
  if (typeof error === "string") return { code: "IPC_REJECTED", message: "" };
  return { code: "UNKNOWN", message: "" };
}

/** The shell's JSON parser rejects unpaired UTF-16 surrogates, so catch them before sending. */
export function isWellFormed(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        index++;
        continue;
      }
      return false;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

export async function rpc<M extends keyof Methods>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  if (Object.values(params).some((value) => typeof value === "string" && !isWellFormed(value))) {
    throw { code: "MALFORMED_TEXT", message: "" } satisfies AppError;
  }
  if ("dictionary" in params && params.dictionary?.some((term) => !isWellFormed(term))) {
    throw { code: "INVALID_DICTIONARY", message: "" } satisfies AppError;
  }
  try {
    return await invoke<Methods[M]["result"]>("rpc", { method, params });
  } catch (error) {
    throw toAppError(error);
  }
}

export async function appStatus(): Promise<AppStatus> {
  try {
    return await invoke<AppStatus>("app_status");
  } catch (error) {
    throw toAppError(error);
  }
}
