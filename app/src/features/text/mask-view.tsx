import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { EmptyState, Pane } from "@/components/pane";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { describeError } from "@/lib/errors";
import { rpc, toAppError, type AppError, type Capabilities, type Match, type MaskResult } from "@/lib/rpc";
import sample from "@/samples/sample-ko.txt?raw";
import { DictionaryEditor } from "./dictionary-editor";
import { HighlightEditor, type Highlight } from "./highlight-editor";
import { KindSummary, MaskedText } from "./rendered-text";
import { INPUT_PANE, Workbench } from "./workbench";

/** Above this length, typing no longer triggers detection. Detection of ~1 MiB takes up to ~33 ms. */
const LIVE_LIMIT = 1_000_000;
const EMPTY_DICTIONARY: readonly string[] = [];

type Input = { text: string; dictionary: readonly string[]; korean_finance?: boolean };
type ForInput<T> = { input: Input; value: T };

function sameInput(previous: Input | undefined, current: Input): boolean {
  return previous?.text === current.text && sameDetectionSettings(previous, current);
}

function sameDetectionSettings(previous: Input | undefined, current: Input): boolean {
  return previous?.dictionary === current.dictionary && previous.korean_finance === current.korean_finance;
}

type MaskViewProps = {
  ready: boolean;
  autoDetect: boolean;
  koreanFinance: boolean;
  dictionary: readonly string[];
  onApplyDictionary: (terms: string[]) => void;
  dictionaryAvailable: boolean | null;
  onDictionaryUnavailable: () => void;
  refreshCapabilities: () => Promise<Capabilities>;
  onMasked: (result: MaskResult) => void;
  onSendToRestore: (text: string) => void;
};

export function MaskView({
  ready,
  autoDetect,
  koreanFinance,
  dictionary,
  onApplyDictionary,
  dictionaryAvailable,
  onDictionaryUnavailable,
  refreshCapabilities,
  onMasked,
  onSendToRestore,
}: MaskViewProps) {
  const [text, setText] = useState("");
  const [detection, setDetection] = useState<ForInput<Match[]> | null>(null);
  const [detectError, setDetectError] = useState<ForInput<AppError> | null>(null);
  const [outcome, setOutcome] = useState<ForInput<MaskResult> | null>(null);
  const [maskError, setMaskError] = useState<ForInput<AppError> | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"chips" | "raw">("chips");
  const latestDetection = useRef(0);
  const dictionaryInactive = dictionaryAvailable === false && dictionary.length > 0;
  const activeDictionary = dictionaryInactive ? EMPTY_DICTIONARY : dictionary;
  const input = useMemo<Input>(() => ({
    text, dictionary: activeDictionary, ...(koreanFinance && { korean_finance: true }),
  }), [text, activeDictionary, koreanFinance]);
  const live = autoDetect && text.length <= LIVE_LIMIT;

  const prepareInput = useCallback(async (input: Input) => {
    if (dictionaryAvailable !== false) return input;
    const { features } = await refreshCapabilities();
    return features.dictionary ? { ...input, dictionary } : input;
  }, [dictionary, dictionaryAvailable, refreshCapabilities]);

  const detect = useCallback(async (input: Input, cancelled: () => boolean = () => false) => {
    const request = ++latestDetection.current;
    setDetectError(null);
    let requestInput = input;
    try {
      requestInput = await prepareInput(input);
      if (cancelled() || request !== latestDetection.current) return;
      const { matches } = await rpc("detect", requestInput);
      if (!cancelled() && request === latestDetection.current) setDetection({ input: requestInput, value: matches });
    } catch (error) {
      if (!cancelled() && request === latestDetection.current) {
        const failure = toAppError(error);
        setDetectError({ input: requestInput, value: failure });
        if (failure.code === "DICTIONARY_UNAVAILABLE") onDictionaryUnavailable();
      }
    }
  }, [onDictionaryUnavailable, prepareInput]);

  useEffect(() => {
    if (!ready || !live || !input.text) return;
    let cancelled = false;
    const timer = setTimeout(() => void detect(input, () => cancelled), 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [input, detect, ready, live]);

  const detected = text !== "" && sameInput(detection?.input, input);
  const failed = detectError && sameInput(detectError.input, input) ? detectError.value : null;
  const waiting = text !== "" && ready && live && !detected && !failed;
  // While a live request is on its way, keep the previous highlights instead of flashing them off.
  const matches = detection && (detected || waiting) && sameDetectionSettings(detection.input, input) ? detection.value : [];
  const highlights = useMemo<Highlight[]>(() => matches.map((match) => ({ ...match, tone: match.kind })), [matches]);
  const canMask = ready && !busy && text !== "" && (!detected || matches.length > 0);
  const settingsChanged = outcome !== null && !sameDetectionSettings(outcome.input, input);
  const settingsMessage = outcome?.input.korean_finance !== input.korean_finance
    ? "탐지 설정이 바뀌었습니다 · 다시 가리기" : "사전이 바뀌었습니다 · 다시 가리기";
  const stale = outcome !== null && !sameInput(outcome.input, input);
  const currentMaskError = maskError && sameInput(maskError.input, input) ? maskError.value : null;

  async function mask() {
    if (!canMask) return;
    setBusy(true);
    setMaskError(null);
    let requestInput = input;
    try {
      requestInput = await prepareInput(input);
      const result = await rpc("mask_text", requestInput);
      if (!result.keyset_id) {
        setMaskError({ input: requestInput, value: { code: "NOTHING_TO_MASK", message: "" } });
        return;
      }
      setOutcome({ input: requestInput, value: result });
      onMasked(result);
    } catch (error) {
      const failure = toAppError(error);
      setMaskError({ input: requestInput, value: failure });
      if (failure.code === "DICTIONARY_UNAVAILABLE") onDictionaryUnavailable();
    } finally {
      setBusy(false);
    }
  }

  const inputStatus = !text
    ? (autoDetect ? "붙여넣거나 입력하면 바로 탐지합니다" : "텍스트를 입력한 뒤 탐지를 실행하세요")
    : detected
      ? `탐지 ${matches.length}건`
      : !ready
        ? "veilkit이 준비되면 탐지합니다"
        : !live
          ? (autoDetect ? "텍스트가 길어 실시간 탐지를 멈췄습니다" : "자동 탐지가 꺼져 있습니다")
          : failed
            ? "탐지하지 못했습니다"
            : "탐지 중…";

  return (
    <Workbench>
      <Pane
        title="입력"
        titleId="mask-input-title"
        meta={<span aria-live="polite">{inputStatus}</span>}
        className={INPUT_PANE}
        actions={
          <>
            <DictionaryEditor available={dictionaryAvailable} terms={dictionary} onApply={onApplyDictionary} />
            <Button variant="ghost" size="compact" onClick={() => setText(sample)}>
              합성 샘플
            </Button>
          </>
        }
        footer={
          <>
            {dictionaryInactive && <Notice tone="warning">적용한 사전을 사용할 수 없어 일반 규칙만 적용합니다.</Notice>}
            <KindSummary kinds={matches.map((match) => match.kind)} label="종류별 탐지 건수" />
            {!failed && ((text !== "" && !live && !detected) || (dictionaryInactive && detected)) && (
              <Button variant="outline" size="compact" disabled={!ready} onClick={() => void detect(input)}>
                {detected ? "다시 탐지" : "탐지 실행"}
              </Button>
            )}
            {failed && (
              <>
                <Notice tone="danger">{describeError(failed)}</Notice>
                <Button variant="outline" size="compact" disabled={!ready} onClick={() => void detect(input)}>
                  다시 탐지
                </Button>
              </>
            )}
            {detected && matches.length === 0 && <Notice tone="info">가릴 값이 없습니다</Notice>}
            <Button size="decision" className="ml-auto" disabled={!canMask} onClick={() => void mask()}>
              {busy && <LoaderCircle aria-hidden className="animate-spin" />}
              가리기
              <kbd className="font-mono text-xs opacity-70">⌘↵</kbd>
            </Button>
          </>
        }
      >
        <HighlightEditor
          id="mask-input"
          label="가릴 텍스트"
          value={text}
          onChange={setText}
          highlights={highlights}
          placeholder="이메일, 전화번호, 주민등록번호 같은 값이 들어 있는 텍스트를 붙여넣으세요."
          onSubmit={() => void mask()}
        />
      </Pane>
      <MaskOutput
        result={settingsChanged ? null : outcome?.value ?? null}
        staleMessage={settingsChanged ? settingsMessage : stale ? "입력이 바뀌었습니다 · 다시 가리기" : null}
        error={currentMaskError}
        view={view}
        onViewChange={setView}
        onRemask={canMask ? () => void mask() : undefined}
        onSendToRestore={onSendToRestore}
      />
    </Workbench>
  );
}

type MaskOutputProps = {
  result: MaskResult | null;
  staleMessage: string | null;
  error: AppError | null;
  view: "chips" | "raw";
  onViewChange: (view: "chips" | "raw") => void;
  onRemask: (() => void) | undefined;
  onSendToRestore: (text: string) => void;
};

function MaskOutput({ result, staleMessage, error, view, onViewChange, onRemask, onSendToRestore }: MaskOutputProps) {
  const options = [
    { value: "chips", label: "칩" },
    { value: "raw", label: "원문 토큰" },
  ] as const;
  return (
    <Pane
      title="출력"
      titleId="mask-output-title"
      meta={result?.keyset_id && <span className="font-mono">키셋 {result.keyset_id}</span>}
      actions={<Segmented label="출력 보기" size="compact" value={view} options={options} onChange={onViewChange} />}
      footer={
        <>
          {error && <Notice tone={error.code === "NOTHING_TO_MASK" ? "info" : "danger"}>{describeError(error)}</Notice>}
          {result && <VerifyNotice verified={result.verified} />}
          {staleMessage && (
            <Button variant="link" size="compact" className="px-0" disabled={!onRemask} onClick={onRemask}>
              {staleMessage}
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <CopyButton text={result?.text ?? ""} label="출력 복사" />
            <Button variant="outline" disabled={!result} onClick={() => result && onSendToRestore(result.text)}>
              복원으로 보내기
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </>
      }
    >
      {result ? (
        <div
          role="region"
          aria-label="가린 텍스트"
          tabIndex={0}
          className="editor-layer absolute inset-0 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <MaskedText text={result.text} spans={result.spans} view={view} />
        </div>
      ) : (
        <EmptyState>
          <p className="text-foreground">가린 결과가 여기에 표시됩니다</p>
          <p className="text-meta">입력 중에는 키셋을 만들지 않습니다. 가리기를 누를 때 한 번 저장합니다.</p>
        </EmptyState>
      )}
    </Pane>
  );
}

function VerifyNotice({ verified }: { verified: boolean | null }) {
  if (verified) return <Notice tone="success">복원하면 원문과 정확히 일치합니다</Notice>;
  return <Notice tone="danger">복원 결과가 원문과 다릅니다</Notice>;
}
