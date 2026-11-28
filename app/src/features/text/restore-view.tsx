import { useEffect, useMemo, useState } from "react";
import { EmptyState, Pane } from "@/components/pane";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Notice } from "@/components/ui/notice";
import { describeError } from "@/lib/errors";
import { rpc, toAppError, type AppError, type Kind, type RestoreResult } from "@/lib/rpc";
import { findTokens, shortId } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { HighlightEditor, type Highlight } from "./highlight-editor";
import { RestoredText } from "./rendered-text";
import { INPUT_PANE, Workbench } from "./workbench";

const LIVE_LIMIT = 1_000_000;

type ForInput<T> = { input: string; value: T };

type RestoreViewProps = {
  ready: boolean;
  input: string;
  onInput: (value: string) => void;
  kindOf: (keysetId: string, ordinal: number) => Kind | null;
};

export function RestoreView({ ready, input, onInput, kindOf }: RestoreViewProps) {
  const [outcome, setOutcome] = useState<ForInput<RestoreResult> | null>(null);
  const [failure, setFailure] = useState<ForInput<AppError> | null>(null);
  const [inFlight, setInFlight] = useState<string | null>(null);
  const live = input.length <= LIVE_LIMIT;

  async function restore(value: string, cancelled: () => boolean = () => false) {
    setInFlight(value);
    setFailure((previous) => (previous?.input === value ? null : previous));
    try {
      const result = await rpc("restore_text", { text: value });
      if (!cancelled()) setOutcome({ input: value, value: result });
    } catch (error) {
      if (!cancelled()) setFailure({ input: value, value: toAppError(error) });
    } finally {
      setInFlight((current) => (current === value ? null : current));
    }
  }

  useEffect(() => {
    if (!ready || !live || !input) return;
    let cancelled = false;
    const timer = setTimeout(() => void restore(input, () => cancelled), 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [input, ready, live]);

  const tokens = useMemo(() => findTokens(input), [input]);
  const highlights = useMemo<Highlight[]>(
    () => tokens.map((token) => ({ ...token, tone: kindOf(token.keysetId, token.ordinal) ?? "restored" })),
    [tokens, kindOf],
  );
  const shown = input && outcome ? outcome : null;
  const current = shown !== null && shown.input === input;
  const failed = failure?.input === input ? failure.value : null;
  const waiting = input !== "" && !current && !failed && (inFlight === input || (ready && live));

  const outputStatus = !input || current
    ? undefined
    : waiting
      ? "복원 중…"
      : !ready
        ? "veilkit이 준비되면 복원합니다"
        : !live
          ? "텍스트가 길어 실시간 복원을 멈췄습니다"
          : "입력이 바뀌었습니다";

  return (
    <Workbench>
      <Pane
        title="가린 텍스트"
        titleId="restore-input-title"
        meta={<span aria-live="polite">{input ? `토큰 ${tokens.length}개` : "LLM 답변처럼 토큰이 섞인 텍스트를 붙여넣으세요"}</span>}
        className={INPUT_PANE}
        footer={
          <>
            {!live && !current && (
              <>
                <Notice tone="info">텍스트가 길어 실시간 복원을 멈췄습니다</Notice>
                <Button variant="outline" size="compact" disabled={!ready} onClick={() => void restore(input)}>
                  복원 실행
                </Button>
              </>
            )}
            {failed && (
              <>
                <Notice tone="danger">{describeError(failed)}</Notice>
                <Button variant="outline" size="compact" disabled={!ready} onClick={() => void restore(input)}>
                  다시 시도
                </Button>
              </>
            )}
            <p className="text-meta text-muted-foreground">복원은 키셋을 읽기만 하고 새로 저장하지 않습니다.</p>
          </>
        }
      >
        <HighlightEditor
          id="restore-input"
          label="복원할 텍스트"
          value={input}
          onChange={onInput}
          highlights={highlights}
          placeholder="[[veilkit:…]] 토큰이 들어 있는 텍스트를 붙여넣으면 키셋을 찾아 바로 복원합니다."
        />
      </Pane>
      <Pane
        title="복원 결과"
        titleId="restore-output-title"
        meta={outputStatus && <span aria-live="polite">{outputStatus}</span>}
        footer={
          <>
            {current && <RestoreSummary result={shown.value} />}
            <CopyButton className="ml-auto" text={current ? shown.value.text : ""} label="결과 복사" />
          </>
        }
      >
        {shown ? (
          <div
            role="region"
            aria-label="복원한 텍스트"
            aria-busy={!current}
            tabIndex={0}
            className={cn(
              "editor-layer absolute inset-0 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              !current && "opacity-50",
            )}
          >
            <RestoredText result={shown.value} kindOf={kindOf} />
          </div>
        ) : (
          <EmptyState>
            <p className="text-foreground">복원 결과가 여기에 표시됩니다</p>
            <p className="text-meta">가리기 화면의 결과를 “복원으로 보내기”로 가져올 수도 있습니다.</p>
          </EmptyState>
        )}
      </Pane>
    </Workbench>
  );
}

function RestoreSummary({ result }: { result: RestoreResult }) {
  const ordinalMissing = result.unresolved.filter((span) => span.reason === "ordinal_missing").length;
  const keysetMissing = result.unresolved.length - ordinalMissing;
  const empty = result.keysets.length === 0 && result.malformed.length === 0;
  return (
    <div className="flex min-w-0 flex-col gap-1" aria-live="polite">
      {empty && <Notice tone="info">토큰을 찾지 못해 입력을 그대로 보여 줍니다</Notice>}
      {result.keysets.length > 0 && (
        <ul aria-label="인식한 키셋" className="flex flex-wrap gap-x-3 gap-y-1">
          {result.keysets.map((keyset) => (
            <li key={keyset.id} title={keyset.id}>
              <Notice tone={keyset.status === "found" ? "success" : "danger"}>
                <span className="font-mono">{shortId(keyset.id)}</span>{" "}
                {keyset.status === "found" ? "저장소에 있음" : keyset.status === "missing" ? "저장소에 없음" : "읽을 수 없음"}
              </Notice>
            </li>
          ))}
        </ul>
      )}
      {ordinalMissing > 0 && <Notice tone="warning">키셋에 없는 번호의 토큰 {ordinalMissing}개는 그대로 두었습니다</Notice>}
      {keysetMissing > 0 && <Notice tone="warning">찾지 못한 키셋의 토큰 {keysetMissing}개는 그대로 두었습니다</Notice>}
      {result.malformed.length > 0 && (
        <Notice tone="warning">형식이 깨진 토큰 {result.malformed.length}개는 복원하지 않았습니다</Notice>
      )}
    </div>
  );
}
