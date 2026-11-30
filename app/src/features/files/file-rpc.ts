import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { toAppError, type AppError, type Capabilities } from "@/lib/rpc";

export type FileFormat = keyof Omit<Capabilities["formats"], "text" | "image" | "xlsx_umya">;
export type SelectedFile = { id: string; name: string; format: FileFormat };
export type FileResult = { name: string; format: FileFormat; keyset_id: string; verified?: boolean | null };
export type FileOptions = {
  header?: boolean;
  columns?: [number, number];
  rows?: [number, number];
  sheet?: string;
  header_rows?: number;
  mode?: "pii" | "all" | "all_cells";
  engine?: "openpyxl" | "umya";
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
