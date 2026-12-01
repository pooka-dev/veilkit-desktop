import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { invokeFileCommand } from "@/features/files/file-rpc";
import { describeError } from "@/lib/errors";
import { toAppError, type AppError } from "@/lib/rpc";

const DIRECTIONS = [{ value: "mask", label: "일괄 가리기" }, { value: "restore", label: "일괄 복원" }] as const;
const PHASES = {
  running: "처리 중", pausing: "일시정지 요청됨", paused: "일시정지", cancelling: "취소 요청됨",
  cancelled: "취소됨", completed: "완료", failed: "작업 상태 저장 실패",
};
type Phase = keyof typeof PHASES;
type Selection = { id: string; label: string; folder: boolean };
type Snapshot = {
  id: string;
  phase: Phase;
  restore: boolean;
  total: number;
  done: number;
  failed: number;
  skipped: number;
  issues: { path: string; code: string }[];
  error: AppError | null;
};

function isActive(phase?: Phase): boolean {
  return phase === "running" || phase === "pausing" || phase === "paused" || phase === "cancelling";
}

export function BulkWorkbench({ ready, koreanFinance = false }: { ready: boolean; koreanFinance?: boolean }) {
  const [direction, setDirection] = useState<"mask" | "restore">("mask");
  const [source, setSource] = useState<Selection | null>(null);
  const [job, setJob] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = isActive(job?.phase);
  const restore = direction === "restore";

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const result = await invokeFileCommand<Snapshot | null>("bulk_status");
        if (mounted) {
          setJob(result);
          if (result && isActive(result.phase)) setDirection(result.restore ? "restore" : "mask");
        }
      } finally {
        if (mounted) timer = setTimeout(() => void update().catch(() => {}), 400);
      }
    }
    void update().catch(() => {});
    const listening = listen<{ Ok: Selection } | { Err: AppError }>("veilkit-bulk-drop", ({ payload }) => {
      if (!mounted) return;
      if ("Ok" in payload) {
        setSource(payload.Ok);
        setError("");
      } else {
        setError(describeError(payload.Err));
      }
    });
    void listening.catch(() => {});
    return () => {
      mounted = false;
      clearTimeout(timer);
      void listening.then((unlisten) => unlisten(), () => {});
    };
  }, []);

  async function action(run: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await run();
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setBusy(false);
    }
  }

  function choose(pick: "folder" | "files") {
    void action(async () => {
      const selected = await invokeFileCommand<Selection | null>("bulk_pick", { pick });
      if (selected) setSource(selected);
    });
  }

  function start() {
    if (!source) return;
    void action(async () => {
      const started = await invokeFileCommand<Snapshot | null>("bulk_start", {
        inputId: source.id, restore, ...(!restore && koreanFinance && { koreanFinance }),
      });
      if (started) setJob(started);
    });
  }

  function control(controlAction: "pause" | "resume" | "cancel" | "retry") {
    if (!job) return;
    void action(async () => {
      const updated = controlAction === "retry"
        ? await invokeFileCommand<Snapshot>("bulk_retry", { jobId: job.id })
        : await invokeFileCommand<Snapshot>("bulk_control", { jobId: job.id, action: controlAction });
      setJob(updated);
    });
  }

  return (
    <div className="h-full overflow-y-auto bg-card">
      <section className="mx-auto max-w-3xl space-y-5 p-6" aria-labelledby="bulk-heading">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="bulk-heading" className="font-display text-heading font-semibold">벌크 작업대</h1>
          <Segmented label="벌크 작업 방향" value={direction} options={DIRECTIONS} onChange={(next) => {
            if (!busy && !active) setDirection(next);
          }} />
        </header>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-workspace-divider bg-background p-4">
          <FolderOpen aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="break-all font-medium">{source?.label ?? (restore ? "manifest가 있는 폴더를 끌어놓으세요" : "폴더 또는 여러 파일을 끌어놓으세요")}</p>
            <p className="text-meta text-muted-foreground">
              {restore ? "veilkit-manifest.json에 기록된 파일이 복원됩니다." : "파일마다 키셋이 생성되고, 결과 폴더에 manifest가 저장됩니다."}
            </p>
          </div>
          <Button variant="outline" disabled={active || busy} onClick={() => choose("folder")}>폴더 선택</Button>
          {!restore && <Button variant="outline" disabled={active || busy} onClick={() => choose("files")}>여러 파일 선택</Button>}
        </div>
        <Button size="decision" disabled={!ready || !source || active || busy || (restore && !source.folder)} onClick={start}>
          결과 폴더 선택 후 {restore ? "복원" : "가리기"}
        </Button>
        {error && <div role="alert"><Notice tone="danger">{error}</Notice></div>}
        {job && (
          <section aria-labelledby="job-heading" className="space-y-3 rounded-lg border border-workspace-divider p-4">
            <h2 id="job-heading" className="font-semibold">{job.restore ? "일괄 복원" : "일괄 가리기"}</h2>
            <progress className="block h-2 w-full accent-primary" aria-label="파일 처리 진행률"
              value={job.done + job.failed + job.skipped} max={Math.max(job.total, 1)} />
            <p role="status" className="text-meta text-muted-foreground">
              {PHASES[job.phase]} · 전체 {job.total}개 · 성공 {job.done}개 · 실패 {job.failed}개 · 건너뜀 {job.skipped}개
            </p>
            {job.error && <Notice tone="danger">{describeError(job.error)}</Notice>}
            <div className="flex flex-wrap gap-2">
              {job.phase === "running" && <Button variant="outline" disabled={busy} onClick={() => control("pause")}>일시정지</Button>}
              {(job.phase === "pausing" || job.phase === "paused") && (
                <Button variant="outline" disabled={busy} onClick={() => control("resume")}>계속 처리</Button>
              )}
              {active && job.phase !== "cancelling" && <Button variant="outline" disabled={busy} onClick={() => control("cancel")}>취소</Button>}
              {(job.phase === "completed" || job.phase === "cancelled") &&
                (job.failed > 0 || job.done + job.skipped < job.total) && (
                <Button variant="outline" disabled={busy} onClick={() => control("retry")}>남은 파일 다시 처리</Button>
              )}
            </div>
            {job.issues.length > 0 && (
              <details className="text-meta">
                <summary className="cursor-pointer">실패하거나 건너뛴 파일 {job.failed + job.skipped}개</summary>
                <ul className="mt-2 space-y-2">
                  {job.issues.map(({ path, code }) => (
                    <li key={path}>
                      <p className="break-all font-medium">{path}</p>
                      <p className="text-muted-foreground">{describeError({ code, message: "" })}</p>
                    </li>
                  ))}
                </ul>
                {job.failed + job.skipped > job.issues.length && <p className="mt-2 text-muted-foreground">처음 30개 항목을 표시합니다.</p>}
              </details>
            )}
          </section>
        )}
      </section>
    </div>
  );
}
