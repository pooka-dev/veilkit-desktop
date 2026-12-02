import { useEffect, useLayoutEffect, useState } from "react";
import type { FileOptions } from "@/features/files/file-rpc";

export type Theme = "system" | "light" | "dark";
export type FileMode = NonNullable<FileOptions["mode"]>;
export type XlsxEngine = NonNullable<FileOptions["engine"]>;

export type Preferences = {
  theme: Theme;
  settingsSidebar: "left" | "right";
  autoDetect: boolean;
  koreanFinance: boolean;
  xlsx: { engine: XlsxEngine; mode: FileMode; headerRows: number };
  csv: { header: boolean; mode: Exclude<FileMode, "all_cells"> };
};

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  settingsSidebar: "left",
  autoDetect: true,
  koreanFinance: false,
  xlsx: { engine: "openpyxl", mode: "pii", headerRows: 1 },
  csv: { header: true, mode: "pii" },
};

export const MAX_XLSX_ROWS = 1_048_576;
export const PREFERENCES_KEY = "veilkit.preferences.v1";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function validHeaderRows(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_XLSX_ROWS;
}

function readPreferences(): Preferences {
  try {
    const saved = record(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? "{}"));
    const xlsx = record(saved.xlsx);
    const csv = record(saved.csv);
    const engine = xlsx.engine === "umya" ? "umya" : "openpyxl";
    return {
      theme: saved.theme === "light" || saved.theme === "dark" ? saved.theme : "system",
      settingsSidebar: saved.settingsSidebar === "right" ? "right" : DEFAULT_PREFERENCES.settingsSidebar,
      autoDetect: saved.autoDetect !== false,
      koreanFinance: saved.koreanFinance === true,
      xlsx: {
        engine,
        mode: xlsx.mode === "all" || (xlsx.mode === "all_cells" && engine === "openpyxl") ? xlsx.mode : "pii",
        headerRows: validHeaderRows(xlsx.headerRows) ? xlsx.headerRows : DEFAULT_PREFERENCES.xlsx.headerRows,
      },
      csv: { header: csv.header !== false, mode: csv.mode === "all" ? "all" : "pii" },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(readPreferences);
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    try {
      window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [preferences]);

  useLayoutEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    function applyTheme() {
      const theme = preferences.theme === "system" ? (media?.matches ? "dark" : "light") : preferences.theme;
      document.documentElement.dataset.theme = theme;
    }
    applyTheme();
    if (preferences.theme !== "system") return;
    media?.addEventListener("change", applyTheme);
    return () => media?.removeEventListener("change", applyTheme);
  }, [preferences.theme]);

  return { preferences, setPreferences, saveFailed };
}
