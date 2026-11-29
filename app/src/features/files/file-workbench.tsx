import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { describeError } from "@/lib/errors";
import { toAppError, type Capabilities } from "@/lib/rpc";
import {
  listenForFileDrop, pickFile, processFile,
  type FileFormat, type FileOperation, type FileOptions, type FileResult, type SelectedFile,
} from "./file-rpc";

const DIRECTIONS = [{ value: "mask", label: "가리기" }, { value: "restore", label: "복원" }] as const;
const FORMATS = { docx: "DOCX", hwpx: "HWPX", xlsx: "XLSX", csv: "CSV", markdown: "Markdown" };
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

const DEFAULTS: Settings = {
  header: true, mode: "pii", engine: "openpyxl", sheet: "", rows: "", columns: "", headerRows: "1",
};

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

function fileOptions(format: FileFormat, settings: Settings, direction: FileOperation["kind"]): FileOptions {
  const { header, engine, mode, sheet, rows, columns, headerRows } = settings;
  if (format === "csv") {
    if (direction === "restore") return { header };
    return { header, mode: mode === "all_cells" ? "all" : mode, columns: range(columns, "열", 16 * 1024 * 1024) };
  }
  if (format === "xlsx") {
    if (direction === "restore") return { engine };
    const count = Number(headerRows);
    if (!/^\d+$/.test(headerRows) || !Number.isSafeInteger(count) || count > 1_048_576) {
      throw new Error("헤더 행 수를 0부터 1,048,576 사이의 정수로 입력하세요.");
    }
    return {
      engine, mode, sheet: sheet.trim() ? sheet : undefined, header_rows: count,
      rows: range(rows, "행", 1_048_576), columns: range(columns, "열", 16_384),
    };
  }
  return {};
}

export function FileWorkbench({ capabilities }: { capabilities: Capabilities | null }) {
  const [direction, setDirection] = useState<FileOperation["kind"]>("mask");
  const [input, setInput] = useState<SelectedFile | null>(null);
  const [settings, setSettings] = useState(DEFAULTS);
  const [keysetId, setKeysetId] = useState("");
  const [busy, setBusy] = useState<"pick" | "process" | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<FileResult | null>(null);
  const format = input?.format;
  const supported = format && capabilities?.formats[format];

  useEffect(() => {
    let active = true;
    const subscription = listenForFileDrop((reply) => {
      if (!active) return;
      if ("Ok" in reply) {
        setInput(reply.Ok);
        setResult(null);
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
        setInput(selected);
        setResult(null);
      }
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input || !supported || busy) return;
    setError("");
    let options: FileOptions;
    try {
      options = fileOptions(input.format, settings, direction);
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    const operation: FileOperation = direction === "mask"
      ? { kind: "mask", options }
      : { kind: "restore", options, keyset_id: keysetId.trim() };
    setBusy("process");
    try {
      const completed = await processFile(input.id, operation);
      if (completed) setResult(completed);
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setBusy(null);
    }
  }

  function changeDirection(next: FileOperation["kind"]) {
    if (busy || next === direction) return;
    setDirection(next);
    setResult(null);
    setError("");
  }

  return (
    <div className="h-full overflow-y-auto bg-card">
      <section aria-labelledby="file-heading" className="mx-auto max-w-3xl space-y-5 p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="file-heading" className="font-display text-heading font-semibold">파일 작업대</h1>
          <Segmented label="파일 작업 방향" value={direction} options={DIRECTIONS} onChange={changeDirection} />
        </header>
        <form onSubmit={submit} className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-workspace-divider bg-background p-4">
            <FileUp aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="break-all font-medium">{input?.name ?? "파일을 끌어놓으세요"}</p>
              <p className="text-meta text-muted-foreground">
                {format ? FORMATS[format] : "DOCX · HWPX · XLSX · CSV · Markdown · 최대 16 MiB"}
              </p>
            </div>
            <Button variant="outline" disabled={busy !== null} onClick={() => void chooseInput()}>
              {input ? "파일 변경" : "파일 선택"}
            </Button>
          </div>
          {input && capabilities && !supported && (
            <Notice tone="warning">{describeError({ code: "FILE_FORMAT_UNAVAILABLE", message: "" })}</Notice>
          )}
          <fieldset disabled={busy !== null} className="space-y-4">
            {direction === "restore" && (
              <Field label="키셋 ID">
                <input autoComplete="off" spellCheck={false} className={FIELD_CLASS} value={keysetId} onChange={(event) => setKeysetId(event.target.value)} />
              </Field>
            )}
            {format && supported && (
              <FileSettings format={format} direction={direction} settings={settings} onChange={setSettings}
                umya={capabilities.formats.xlsx_umya} />
            )}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="decision" disabled={!supported || busy !== null || (direction === "restore" && !/^[a-f0-9]{32}$/.test(keysetId.trim()))}>
              {direction === "mask" ? "가려서 저장" : "복원해서 저장"}
            </Button>
            <div role="status">{busy === "process" && <Notice tone="info">저장 위치를 선택하면 파일을 처리합니다.</Notice>}</div>
          </div>
          {error && <div role="alert"><Notice tone="danger">{error}</Notice></div>}
        </form>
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
                <Button size="compact" variant="outline" disabled={busy !== null} onClick={() => {
                  setInput(null);
                  setKeysetId(result.keyset_id);
                  changeDirection("restore");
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
  format: FileFormat;
  direction: FileOperation["kind"];
  settings: Settings;
  onChange: (settings: Settings) => void;
  umya: boolean;
}) {
  if (format !== "xlsx" && format !== "csv") return null;
  const xlsx = format === "xlsx";
  const mask = direction === "mask";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {xlsx ? (
        <Field label="XLSX 엔진">
          <select className={FIELD_CLASS} value={settings.engine} onChange={({ target }) => onChange({
            ...settings,
            engine: target.value as Settings["engine"],
            mode: target.value === "umya" && settings.mode === "all_cells" ? "pii" : settings.mode,
          })}>
            <option value="openpyxl">openpyxl</option>
            <option value="umya" disabled={!umya}>umya{!umya && " (미설치)"}</option>
          </select>
        </Field>
      ) : (
        <label className="flex min-h-control items-center gap-2">
          <input type="checkbox" checked={settings.header} onChange={({ target }) => onChange({ ...settings, header: target.checked })} />
          첫 행은 헤더
        </label>
      )}
      {mask && (
        <>
          <Field label="가리기 방식">
            <select className={FIELD_CLASS} value={!xlsx && settings.mode === "all_cells" ? "all" : settings.mode}
              onChange={({ target }) => onChange({ ...settings, mode: target.value as Settings["mode"] })}>
              <option value="pii">탐지한 값</option>
              <option value="all">모든 텍스트 셀</option>
              {xlsx && <option value="all_cells" disabled={settings.engine === "umya"}>값이 있는 모든 셀</option>}
            </select>
          </Field>
          {xlsx && (
            <>
              <Field label="시트 이름 (비우면 전체)">
                <input className={FIELD_CLASS} value={settings.sheet} onChange={({ target }) => onChange({ ...settings, sheet: target.value })} />
              </Field>
              <Field label="헤더 행 수">
                <input className={FIELD_CLASS} inputMode="numeric" value={settings.headerRows} onChange={({ target }) => onChange({ ...settings, headerRows: target.value })} />
              </Field>
              <Field label="행 범위 (비우면 전체)">
                <input className={FIELD_CLASS} placeholder="2-5" value={settings.rows} onChange={({ target }) => onChange({ ...settings, rows: target.value })} />
              </Field>
            </>
          )}
          <Field label="열 범위 (비우면 전체)">
            <input className={FIELD_CLASS} placeholder="2-5" value={settings.columns} onChange={({ target }) => onChange({ ...settings, columns: target.value })} />
          </Field>
        </>
      )}
    </div>
  );
}
