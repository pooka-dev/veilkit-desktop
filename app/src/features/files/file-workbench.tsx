import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { DEFAULT_PREFERENCES, MAX_XLSX_ROWS, type Preferences } from "@/features/settings/preferences";
import { MediaReview } from "./media-review";
import { PayloadReview } from "./payload-review";
import { describeError } from "@/lib/errors";
import { toAppError, type Capabilities } from "@/lib/rpc";
import {
  exportPayloadImage, listenForFileDrop, pickFile, processFile,
  type ImageApproval, type FileFormat, type FileOperation, type FileOptions, type FileResult, type SelectedFile,
} from "./file-rpc";

const DIRECTIONS = [{ value: "mask", label: "가리기" }, { value: "restore", label: "복원" }] as const;
const MEDIA_MODES = [
  { value: "text", label: "AI용 텍스트" },
  { value: "layout", label: "레이아웃 유지 · JPEG" },
  { value: "file", label: "파일 가리기" },
] as const;
const FORMATS = { docx: "DOCX", hwpx: "HWPX", xlsx: "XLSX", csv: "CSV", markdown: "Markdown", image: "PNG", pdf: "PDF" };
const FIELD_CLASS = "min-h-control w-full rounded-md border border-border bg-card px-2 py-1 text-foreground focus-visible:outline-2 focus-visible:outline-ring";

type Settings = {
  header: boolean;
  mode: NonNullable<FileOptions["mode"]>;
  engine: NonNullable<FileOptions["engine"]>;
  sheet: string;
  rows: string;
  columns: string;
  headerRows: string;
};

type ConfigurableFormat = "xlsx" | "csv";

function initialSettings(format: FileFormat | undefined, preferences: Preferences, umya: boolean): Settings {
  return {
    header: preferences.csv.header,
    mode: format === "xlsx" ? preferences.xlsx.mode : preferences.csv.mode,
    engine: umya ? preferences.xlsx.engine : "openpyxl",
    sheet: "",
    rows: "",
    columns: "",
    headerRows: String(preferences.xlsx.headerRows),
  };
}

function range(value: string, label: string, limit: number): [number, number] | undefined {
  if (!value.trim()) return;
  const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(value.trim());
  const start = Number(match?.[1]);
  const end = Number(match?.[2] ?? match?.[1]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > limit) {
    throw new Error(`${label} 범위를 1부터 ${limit.toLocaleString("ko-KR")} 사이에서 입력하세요. 예시 2-5`);
  }
  return [start, end];
}

function fileOptions(format: FileFormat, settings: Settings, direction: FileOperation["kind"], koreanFinance: boolean): FileOptions {
  const { header, engine, mode, sheet, rows, columns, headerRows } = settings;
  if (format === "csv") {
    if (direction === "restore") return { header };
    return { header, mode: mode === "all_cells" ? "all" : mode, columns: range(columns, "열", 16 * 1024 * 1024) };
  }
  if (format === "xlsx") {
    if (direction === "restore") return { engine };
    const count = Number(headerRows);
    if (!/^\d+$/.test(headerRows) || !Number.isSafeInteger(count) || count > MAX_XLSX_ROWS) {
      throw new Error("헤더 행 수를 0부터 1,048,576 사이의 정수로 입력하세요.");
    }
    return {
      engine, mode, sheet: sheet.trim() ? sheet : undefined, header_rows: count,
      rows: range(rows, "행", MAX_XLSX_ROWS), columns: range(columns, "열", 16_384),
      ...(koreanFinance && mode === "pii" && { korean_finance: true }),
    };
  }
  return {};
}

type FileWorkbenchProps = {
  dictionary?: readonly string[];
  capabilities: Capabilities | null;
  preferences?: Preferences;
  onOpenSettings?: (format: ConfigurableFormat) => void;
};

export function FileWorkbench({ capabilities, preferences = DEFAULT_PREFERENCES, onOpenSettings, dictionary = [] }: FileWorkbenchProps) {
  const [direction, setDirection] = useState<FileOperation["kind"]>("mask");
  const [input, setInput] = useState<SelectedFile | null>(null);
  const [overrides, setOverrides] = useState<Partial<Record<ConfigurableFormat, Partial<Settings>>>>({});
  const [keysetId, setKeysetId] = useState("");
  const [restoreContext, setRestoreContext] = useState<{
    format: FileFormat;
    keysetId: string;
    options: FileOptions;
  } | null>(null);
  const [payloadBusy, setPayloadBusy] = useState(false);
  const [output, setOutput] = useState<{ inputId: string; mode: "text" | "layout" | "file" } | null>(null);
  const [jpegName, setJpegName] = useState("");
  const [busy, setBusy] = useState<"pick" | "process" | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ result: FileResult; options: FileOptions } | null>(null);
  const result = saved?.result;
  const format = input?.format;
  const jpeg = format === "image" && /\.jpe?g$/i.test(input?.name ?? "");
  const supported = format && capabilities?.formats[format] && !(jpeg && direction === "restore");
  const media = format === "image" || format === "pdf";
  const reviewMedia = media && direction === "mask";
  const payloadOnly = capabilities?.features.file_payload_only === true;
  const mode = output && output.inputId === input?.id ? output.mode : "text";
  const payloadOnlyInput = payloadOnly || jpeg;
  const working = busy !== null || payloadBusy;
  const configurable = format === "xlsx" || format === "csv" ? format : null;
  const umya = capabilities?.formats.xlsx_umya ?? false;
  const settings = {
    ...initialSettings(format, preferences, umya),
    ...(configurable && overrides[configurable]),
  };
  if (direction === "restore" && restoreContext?.format === format && restoreContext?.keysetId === keysetId.trim()) {
    if (restoreContext.options.header !== undefined) settings.header = restoreContext.options.header;
    if (restoreContext.options.engine !== undefined) settings.engine = restoreContext.options.engine;
  }
  if (settings.engine === "umya" && settings.mode === "all_cells") settings.mode = "pii";

  function updateSettings(format: ConfigurableFormat, patch: Partial<Settings>) {
    if (direction === "restore") setRestoreContext(null);
    setOverrides((current) => ({ ...current, [format]: { ...current[format], ...patch } }));
  }

  useEffect(() => {
    let active = true;
    const subscription = listenForFileDrop((reply) => {
      if (!active) return;
      if ("Ok" in reply) {
        setJpegName("");
        setInput(reply.Ok);
        setSaved(null);
        setError("");
      } else {
        setError(describeError(reply.Err));
      }
    });
    void subscription.catch(() => {});
    return () => {
      active = false;
      void subscription.then((unlisten) => unlisten(), () => {});
    };
  }, []);

  async function chooseInput() {
    setError("");
    setBusy("pick");
    try {
      const selected = await pickFile();
      if (selected) {
        setJpegName("");
        setInput(selected);
        setSaved(null);
      }
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input || !supported || busy || reviewMedia) return;
    let options: FileOptions;
    try {
      options = fileOptions(input.format, settings, direction, preferences.koreanFinance);
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    await save(options);
  }

  async function save(options: FileOptions) {
    if (!input || !supported || busy) return;
    setError("");
    const operation: FileOperation = direction === "mask"
      ? { kind: "mask", options }
      : { kind: "restore", options, keyset_id: keysetId.trim() };
    setBusy("process");
    try {
      const completed = await processFile(input.id, operation);
      if (completed) setSaved({ result: completed, options });
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setBusy(null);
    }
  }

  async function exportImage(approval: ImageApproval) {
    if (!input) return;
    setBusy("process");
    setError("");
    setJpegName("");
    try {
      setJpegName(await exportPayloadImage(input.id, approval) ?? "");
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setBusy(null);
    }
  }

  function changeDirection(next: FileOperation["kind"]) {
    if (busy || next === direction) return;
    setDirection(next);
    setRestoreContext(null);
    setSaved(null);
    setError("");
  }

  return (
    <div className="h-full overflow-y-auto bg-card">
      <section aria-labelledby="file-heading" className="mx-auto max-w-3xl space-y-5 p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="file-heading" className="font-display text-heading font-semibold">파일 작업대</h1>
          {!payloadOnly && <Segmented label="파일 작업 방향" value={direction} options={DIRECTIONS}
            onChange={(next) => { if (!working) changeDirection(next); }} />}
        </header>
        <form onSubmit={submit} className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-workspace-divider bg-background p-4">
            <FileUp aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="break-all font-medium">{input?.name ?? "파일을 끌어놓으세요"}</p>
              <p className="text-meta text-muted-foreground">
                {format ? (jpeg ? "JPEG" : FORMATS[format]) : payloadOnly ? "PNG · JPEG · PDF · 최대 16 MiB" : "DOCX · HWPX · XLSX · CSV · Markdown · PNG · JPEG · PDF · 최대 16 MiB"}
              </p>
            </div>
            <Button variant="outline" disabled={working} onClick={() => void chooseInput()}>
              {input ? "파일 변경" : "파일 선택"}
            </Button>
          </div>
          {input && capabilities && !supported && (
            <Notice tone="warning">{jpeg && direction === "restore" ? "JPEG는 가리기 탭의 AI용 텍스트와 레이아웃 검토에서 사용하세요." : describeError({ code: "FILE_FORMAT_UNAVAILABLE", message: "" })}</Notice>
          )}
          <fieldset disabled={working} className="space-y-4">
            {direction === "restore" && (
              <Field label="키셋 ID">
                <input autoComplete="off" spellCheck={false} className={FIELD_CLASS} value={keysetId} onChange={(event) => {
                  const next = event.target.value;
                  if (next.trim() !== keysetId.trim()) setRestoreContext(null);
                  setKeysetId(next);
                }} />
              </Field>
            )}
            {configurable && supported && (
              <div className="space-y-3">
                {onOpenSettings && <Button variant="ghost" size="compact" onClick={() => onOpenSettings(configurable)}>기본값 설정</Button>}
                <FileSettings format={configurable} direction={direction} settings={settings}
                  onChange={(patch) => updateSettings(configurable, patch)} umya={umya} />
                {configurable === "xlsx" && direction === "mask" && settings.mode === "pii" && preferences.koreanFinance && (
                  <p className="text-meta text-muted-foreground">
                    한국 금융정보 확장 탐지 켜짐. 숫자 셀까지 가리려면 openpyxl에서 범위를 지정하고 값이 있는 모든 셀을 선택하세요.
                  </p>
                )}
              </div>
            )}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            {!reviewMedia && <Button type="submit" size="decision" disabled={!supported || busy !== null || (direction === "restore" && !/^[a-f0-9]{32}$/.test(keysetId.trim()))}>
              {direction === "mask" ? "가려서 저장" : "복원해서 저장"}
            </Button>}
            <div role="status">{busy === "process" && <Notice tone="info">저장 위치를 선택하면 파일을 처리합니다.</Notice>}</div>
          </div>
          {error && <div role="alert"><Notice tone="danger">{error}</Notice></div>}
        </form>
        {input && supported && reviewMedia && (
          <div key={input.id} className="space-y-4">
            <div role="group" aria-label="미디어 작업" className="flex flex-wrap gap-2">
              {MEDIA_MODES.filter(({ value }) => !payloadOnlyInput || value !== "file").map(({ value, label }) => (
                <Button key={value} variant={mode === value ? "secondary" : "outline"} aria-pressed={mode === value}
                  disabled={working} onClick={() => {
                    setOutput({ inputId: input.id, mode: value });
                    setError("");
                    setJpegName("");
                  }}>{label}</Button>
              ))}
            </div>
            <div hidden={mode !== "text"}>
              <PayloadReview inputId={input.id} pdf={format === "pdf"}
                dictionary={dictionary} koreanFinance={preferences.koreanFinance} busy={working} onBusy={setPayloadBusy}
                onLayout={() => setOutput({ inputId: input.id, mode: "layout" })} />
            </div>
            {mode === "layout" && <p className="text-meta text-muted-foreground">
              공유할 페이지를 직접 확인하세요. 확인한 페이지 한 장을 긴 변 1024px 이하의 JPEG로 저장합니다.
            </p>}
            {mode !== "text" && <MediaReview key={mode} inputId={input.id} disabled={working}
              onSave={mode === "file" ? (approval) => void save(approval) : undefined}
              onExport={mode === "layout" ? (approval) => void exportImage(approval) : undefined} />}
            {jpegName && <div role="status"><Notice tone="success">{jpegName} 저장 완료</Notice></div>}
          </div>
        )}
        {result && (
          <section aria-labelledby="file-result-heading" className="space-y-3 rounded-lg border border-workspace-divider p-4">
            <h2 id="file-result-heading" className="font-semibold">저장 결과</h2>
            <div role="status">
              <Notice tone="success">
                <span className="break-all">{result.name}</span> 저장 완료
                {result.verified === true && " · 복원본과 원본 바이트 일치"}
                {result.verified === null && " · 복원 처리 완료"}
              </Notice>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all text-meta">{result.keyset_id}</code>
              <CopyButton size="compact" text={result.keyset_id} label="키셋 ID 복사" />
              {direction === "mask" && (
                <Button size="compact" variant="outline" disabled={working} onClick={() => {
                  if (!saved) return;
                  setInput(null);
                  setKeysetId(result.keyset_id);
                  changeDirection("restore");
                  setRestoreContext({ format: result.format, keysetId: result.keyset_id, options: saved.options });
                }}>복원으로 전환</Button>
              )}
            </div>
          </section>
        )}
      </section>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 space-y-1"><span className="block text-meta font-medium">{label}</span>{children}</label>;
}

function FileSettings({ format, direction, settings, onChange, umya }: {
  format: ConfigurableFormat;
  direction: FileOperation["kind"];
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  umya: boolean;
}) {
  const xlsx = format === "xlsx";
  const mask = direction === "mask";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {xlsx ? (
        <Field label="XLSX 엔진">
          <select className={FIELD_CLASS} value={settings.engine} onChange={({ target }) => onChange({
            engine: target.value as Settings["engine"],
            ...(target.value === "umya" && settings.mode === "all_cells" ? { mode: "pii" } : {}),
          })}>
            <option value="openpyxl">openpyxl</option>
            <option value="umya" disabled={!umya}>umya{!umya && " (미설치)"}</option>
          </select>
        </Field>
      ) : (
        <label className="flex min-h-control items-center gap-2">
          <input type="checkbox" checked={settings.header} onChange={({ target }) => onChange({ header: target.checked })} />
          첫 행은 헤더
        </label>
      )}
      {mask && (
        <>
          <Field label="가리기 방식">
            <select className={FIELD_CLASS} value={settings.mode}
              onChange={({ target }) => onChange({ mode: target.value as Settings["mode"] })}>
              <option value="pii">탐지한 값</option>
              <option value="all">모든 텍스트 셀</option>
              {xlsx && <option value="all_cells" disabled={settings.engine === "umya"}>값이 있는 모든 셀</option>}
            </select>
          </Field>
          {xlsx && (
            <>
              <Field label="시트 이름 (비우면 전체)">
                <input className={FIELD_CLASS} value={settings.sheet} onChange={({ target }) => onChange({ sheet: target.value })} />
              </Field>
              <Field label="헤더 행 수">
                <input className={FIELD_CLASS} inputMode="numeric" value={settings.headerRows} onChange={({ target }) => onChange({ headerRows: target.value })} />
              </Field>
              <Field label="행 범위 (비우면 전체)">
                <input className={FIELD_CLASS} placeholder="2-5" value={settings.rows} onChange={({ target }) => onChange({ rows: target.value })} />
              </Field>
            </>
          )}
          <Field label="열 범위 (비우면 전체)">
            <input className={FIELD_CLASS} placeholder="2-5" value={settings.columns} onChange={({ target }) => onChange({ columns: target.value })} />
          </Field>
        </>
      )}
    </div>
  );
}
