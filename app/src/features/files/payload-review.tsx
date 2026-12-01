import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Notice } from "@/components/ui/notice";
import { describeError } from "@/lib/errors";
import { isWellFormed, toAppError } from "@/lib/rpc";
import { preparePayload, restorePayload, type PreparedPayload } from "./file-rpc";

const PAGE_SOURCE = {
  text: "텍스트 레이어",
  ocr: "OCR",
  mixed: "텍스트 레이어 + OCR",
  unavailable: "OCR 사용 불가",
  incomplete: "OCR 미완료",
  no_text: "읽힌 글자 없음",
};

const FIELD = "min-h-28 w-full resize-y rounded-md border border-input bg-background p-2 text-sm";
const LIMIT = 250_000;

export function PayloadReview({ inputId, pdf, dictionary, koreanFinance, busy, onBusy, onLayout }: {
  inputId: string;
  pdf: boolean;
  dictionary: readonly string[];
  koreanFinance: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onLayout: () => void;
}) {
  const [visibleOnly, setVisibleOnly] = useState(false);
  const [prepared, setPrepared] = useState<{ draft: PreparedPayload; koreanFinance: boolean } | null>(null);
  const [text, setText] = useState("");
  const [approved, setApproved] = useState(false);
  const [response, setResponse] = useState("");
  const [restored, setRestored] = useState<{ text: string; restored: number } | null>(null);
  const [pending, setPending] = useState<"prepare" | "restore" | null>(null);
  const [error, setError] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const draft = prepared?.draft;
  const stale = prepared !== null && prepared.koreanFinance !== koreanFinance;
  const canApprove = !stale && !!text.trim() && isWellFormed(text);
  const missingPages = draft?.pages.some((source) => source === "unavailable" || source === "incomplete" || source === "no_text");

  async function prepare() {
    setPending("prepare");
    onBusy(true);
    setError("");
    setPrepared(null);
    setApproved(false);
    setResponse("");
    setRestored(null);
    try {
      const result = await preparePayload(inputId, dictionary, visibleOnly, koreanFinance);
      setPrepared({ draft: result, koreanFinance });
      setText(result.text);
      requestAnimationFrame(() => editor.current?.focus());
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setPending(null);
      onBusy(false);
    }
  }

  async function restore() {
    if (!draft || !isWellFormed(response)) return;
    setPending("restore");
    setError("");
    setRestored(null);
    try {
      setRestored(await restorePayload(draft.id, response));
    } catch (failure) {
      setError(describeError(toAppError(failure)));
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-labelledby="payload-heading" className="space-y-4 rounded-lg border border-workspace-divider p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="payload-heading" className="font-semibold">AI용 텍스트</h2>
        <Button variant="outline" disabled={busy || pending !== null} onClick={() => void prepare()}>
          {draft ? "다시 추출" : "텍스트 추출"}
        </Button>
      </div>
      {pdf && <label className="flex items-center gap-2 text-meta text-muted-foreground">
        <input type="checkbox" checked={visibleOnly} disabled={busy || pending !== null}
          onChange={(event) => { setVisibleOnly(event.target.checked); setPrepared(null); setApproved(false); }} />
        표시된 내용만 OCR
      </label>}
      {pending === "prepare" && <div role="status"><Notice tone="info">텍스트를 추출하고 있습니다. 스캔 페이지는 OCR을 실행합니다.</Notice></div>}
      {error && <div role="alert"><Notice tone="danger">{error}</Notice></div>}
      {draft && (
        <>
          <details className="text-meta text-muted-foreground">
            <summary className="cursor-pointer">{draft.pages.length}페이지 · 서로 다른 치환값 {draft.substitutions}개</summary>
            <ol className="mt-2 max-h-36 list-decimal overflow-auto pl-6">
              {draft.pages.map((source, index) => <li key={index}>{PAGE_SOURCE[source]}</li>)}
            </ol>
          </details>
          {missingPages && <Notice tone="warning">일부 페이지에서 텍스트를 얻지 못했습니다. 페이지별 결과를 열어 누락된 내용을 확인하고 보완하세요.</Notice>}
          {stale && <Notice tone="warning">금융정보 탐지 설정이 바뀌었습니다. 공유하려면 텍스트를 다시 추출하세요.</Notice>}
          {draft.recommended === "image" && (
            <div className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
              글자가 적은 페이지가 있습니다. 배치나 도형이 중요하면 해당 페이지를 이미지로 검토하세요.
              <Button variant="ghost" size="compact" disabled={busy} onClick={onLayout}>레이아웃 검토</Button>
            </div>
          )}
          <label className="block space-y-1">
            <span className="text-sm font-medium">공유할 텍스트</span>
            <textarea ref={editor} className={FIELD} rows={10} maxLength={LIMIT} spellCheck={false}
              value={text} onChange={(event) => { setText(event.target.value); setApproved(false); }} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={approved && !stale} disabled={!canApprove}
                onChange={(event) => setApproved(event.target.checked)} />
              누락된 내용과 남아 있는 개인정보를 확인했습니다
            </label>
            <CopyButton text={text} disabled={!approved || busy || !canApprove} label="검토한 텍스트 복사" />
          </div>
          <details className="space-y-2 border-t border-workspace-divider pt-3">
            <summary className="cursor-pointer text-sm font-medium">AI 응답 복원</summary>
            <p className="text-meta text-muted-foreground">원래 치환 토큰을 그대로 유지하면 이 작업에서 복원할 수 있습니다.</p>
            <label className="block space-y-1">
              <span className="text-sm">AI 응답</span>
              <textarea className={FIELD} value={response} maxLength={LIMIT} spellCheck={false} disabled={pending === "restore"}
                onChange={(event) => { setResponse(event.target.value); setRestored(null); }} />
            </label>
            <Button variant="outline" disabled={busy || pending !== null || !response.trim() || !isWellFormed(response)}
              onClick={() => void restore()}>{pending === "restore" ? "복원 중" : "응답 복원"}</Button>
            {restored && (
              <>
                <p role="status" className="text-meta text-muted-foreground">{restored.restored}개 토큰 복원</p>
                <textarea aria-label="복원된 응답" className={FIELD} value={restored.text} readOnly spellCheck={false} />
              </>
            )}
          </details>
        </>
      )}
    </section>
  );
}
