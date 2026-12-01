import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { toAppError, type AppError, type Capabilities } from "@/lib/rpc";

export type FileFormat = keyof Omit<Capabilities["formats"], "text" | "xlsx_umya">;
export type SelectedFile = { id: string; name: string; format: FileFormat };
export type FileResult = { name: string; format: FileFormat; keyset_id: string; verified?: boolean | null };
export type Bounds = [left: number, top: number, right: number, bottom: number];
export type MediaPreview = {
  page: number;
  pages: number;
  width: number;
  height: number;
  preview: string;
  source_digest: string;
  ocr_status: "ready" | "unavailable" | "failed";
  regions: { kind: string; bounds: Bounds }[];
};

export type MediaApproval = {
  source_digest: string;
  reviewed_pages: number[];
  regions: { page: number; bounds: Bounds }[];
};

export type FileOptions = Partial<MediaApproval> & {
  header?: boolean;
  columns?: [number, number];
  rows?: [number, number];
  sheet?: string;
  header_rows?: number;
  mode?: "pii" | "all" | "all_cells";
  engine?: "openpyxl" | "umya";
  korean_finance?: boolean;
};
export type FileOperation =
  | { kind: "mask"; options: FileOptions }
  | { kind: "restore"; options: FileOptions; keyset_id: string };

export async function invokeFileCommand<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(name, args);
  } catch (error) {
    throw toAppError(error);
  }
}

export function pickFile(): Promise<SelectedFile | null> {
  return invokeFileCommand("pick_file");
}

export function processFile(inputId: string, operation: FileOperation): Promise<FileResult | null> {
  return invokeFileCommand("process_file", { inputId, operation });
}

type DropResult = { Ok: SelectedFile } | { Err: AppError };

export function listenForFileDrop(receive: (result: DropResult) => void): Promise<UnlistenFn> {
  return listen<DropResult>("veilkit-file-drop", (event) => receive(event.payload));
}

export function previewMedia(inputId: string, page: number, layout = false): Promise<MediaPreview> {
  return invokeFileCommand("preview_media", { inputId, page, layout });
}


export type PreparedPayload = {
  id: string;
  text: string;
  pages: ("text" | "ocr" | "mixed" | "unavailable" | "incomplete" | "no_text")[];
  recommended: "text" | "image";
  substitutions: number;
};
export type ImageApproval = { page: number; digest: string; bounds: Bounds[] };

export function preparePayload(inputId: string, dictionary: readonly string[], visibleOnly: boolean, koreanFinance: boolean): Promise<PreparedPayload> {
  return invokeFileCommand("prepare_payload", { inputId, dictionary, visibleOnly, ...(koreanFinance && { koreanFinance }) });
}

export function restorePayload(id: string, text: string): Promise<{ text: string; restored: number }> {
  return invokeFileCommand("restore_payload", { id, text });
}

export function exportPayloadImage(inputId: string, approval: ImageApproval): Promise<string | null> {
  return invokeFileCommand("export_payload_image", { inputId, approval });
}
