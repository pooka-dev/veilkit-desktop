import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowLeft, ArrowRight, Plus, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { describeError } from "@/lib/errors";
import { toAppError } from "@/lib/rpc";
import { previewMedia, type Bounds, type ImageApproval, type MediaApproval, type MediaPreview } from "./file-rpc";

type Point = [number, number];
type Area = { kind: string; bounds: Bounds };
type PageReview = { confirmed: boolean; areas: Area[] };
type Review = { digest: string; pages: Record<number, PageReview> };

const EDGE_LABELS = ["왼쪽", "위쪽", "오른쪽", "아래쪽"] as const;
const REGION_LIMIT = 2000;
const LABELS: Record<string, string> = {
  NAME: "이름", ADDRESS: "주소", PHONE: "전화번호", EMAIL: "이메일", RRN: "주민등록번호",
  CARD: "카드번호", ACCOUNT: "계좌번호", BIZNO: "사업자등록번호", PASSPORT: "여권번호",
  IP: "IP 주소", MANUAL: "수동 영역",
};

function rectangle(start: Point, end: Point): Bounds {
  return [Math.min(start[0], end[0]), Math.min(start[1], end[1]), Math.max(start[0], end[0]), Math.max(start[1], end[1])];
}

function pointer(event: PointerEvent<HTMLDivElement>): Point {
  const box = event.currentTarget.getBoundingClientRect();
  const clamp = (value: number) => Math.max(0, Math.min(10_000, Math.round(value * 10_000)));
  return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
}

function position([left, top, right, bottom]: Bounds) {
  return { left: `${left / 100}%`, top: `${top / 100}%`, width: `${(right - left) / 100}%`, height: `${(bottom - top) / 100}%` };
}

function valid([left, top, right, bottom]: Bounds) {
  return left >= 0 && top >= 0 && right <= 10_000 && bottom <= 10_000 && left < right && top < bottom;
}

export function MediaReview({ inputId, disabled, onSave, onExport }: {
  inputId: string;
  disabled: boolean;
  onSave?: (approval: MediaApproval) => void;
  onExport?: (approval: ImageApproval) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [requestedPage, setRequestedPage] = useState<number | null>(null);
  const [retry, setRetry] = useState(0);
  const [view, setView] = useState<MediaPreview | null>(null);
  const [review, setReview] = useState<Review>({ digest: "", pages: {} });
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [draftEdges, setDraftEdges] = useState<string[] | null>(null);
  const [zoom, setZoom] = useState("fit");
  const [drag, setDrag] = useState<{ start: Point; end: Point } | null>(null);

  const layoutMode = !!onExport;
  useEffect(() => {
    if (requestedPage === null) return;
    let canceled = false;
    const request = layoutMode ? previewMedia(inputId, requestedPage, true) : previewMedia(inputId, requestedPage);
    void request.then((next) => {
      if (canceled) return;
      setReview((current) => {
        const pages = current.digest === next.source_digest ? current.pages : {};
        if (pages[next.page]) return current;
        return { digest: next.source_digest, pages: { ...pages, [next.page]: { confirmed: false, areas: next.regions } } };
      });
      setView(next);
    }).catch((failure: unknown) => {
      if (!canceled) setError(describeError(toAppError(failure)));
    });
    return () => { canceled = true; };
  }, [inputId, requestedPage, retry, layoutMode]);

  useEffect(() => {
    if (view) heading.current?.focus();
  }, [view]);

  function openPage(page: number) {
    setView(null);
    setError("");
    selectArea(null);
    setDrag(null);
    setRequestedPage(page);
    setRetry((value) => value + 1);
  }

  function selectArea(index: number | null) {
    setSelected(index);
    setDraftEdges(null);
  }

  const current = view ? review.pages[view.page] : undefined;
  const pages = Object.entries(review.pages).filter(([, page]) => page.confirmed);
  const checked = pages.map(([page]) => Number(page));
  const regions = pages.flatMap(([page, record]) => record.areas.map(({ bounds }) => ({ page: Number(page), bounds })));
  const areaCount = Object.values(review.pages).reduce((count, page) => count + page.areas.length, 0);
  const canAdd = !disabled && !draftEdges && areaCount < REGION_LIMIT;

  function editAreas(areas: Area[]) {
    if (!view) return;
    setReview((previous) => ({
      ...previous,
      pages: { ...previous.pages, [view.page]: { confirmed: false, areas } },
    }));
  }

  function add(bounds: Bounds) {
    if (!current || !canAdd || !valid(bounds)) return;
    editAreas([...current.areas, { kind: "MANUAL", bounds }]);
    selectArea(current.areas.length);
  }

  if (requestedPage === null) {
    return <Button variant="outline" disabled={disabled} onClick={() => openPage(0)}><ScanLine aria-hidden /> 가림 영역 검토</Button>;
  }
  if (!view || !current) {
    return error ? (
      <div className="space-y-2" role="alert">
        <Notice tone="danger">{error}</Notice>
        <div className="flex flex-wrap gap-2">
          {requestedPage > 0 && <Button variant="outline" onClick={() => openPage(requestedPage - 1)}>이전 페이지</Button>}
          <Button variant="outline" onClick={() => openPage(requestedPage)}>페이지 다시 열기</Button>
        </div>
      </div>
    ) : <div role="status"><Notice tone="info">페이지 미리보기를 준비하고 있습니다…</Notice></div>;
  }

  const area = selected === null ? undefined : current.areas[selected];
  const edgeValues = draftEdges ?? area?.bounds.map((value) => String(value / 100));
  const proposed = draftEdges?.map((value) => value.trim() ? Math.round(Number(value) * 100) : NaN) as Bounds | undefined;
  const invalidEdit = proposed !== undefined && !valid(proposed);
  const draft = drag && rectangle(drag.start, drag.end);
  return (
    <section aria-labelledby="media-review-title" className="space-y-4 rounded-lg border border-border bg-background p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="media-review-title" ref={heading} tabIndex={-1} className="text-heading font-semibold focus-visible:outline-2 focus-visible:outline-ring">가림 영역 검토</h2>
          <p className="text-meta text-muted-foreground">{checked.length}/{view.pages}페이지 검토 완료</p>
        </div>
        <label className="flex items-center gap-2 text-meta">
          배율
          <select className="min-h-control rounded border border-input bg-card px-2" value={zoom}
            onChange={({ target }) => setZoom(target.value)} disabled={disabled}>
            <option value="fit">페이지 맞춤</option>
            <option value="100">100%</option>
            <option value="150">150%</option>
            <option value="200">200%</option>
          </select>
        </label>
        {view.pages > 1 && (
          <nav className="flex items-center gap-2" aria-label="미리보기 페이지">
            <Button variant="outline" size="icon" aria-label="이전 페이지" disabled={disabled || !!draftEdges || view.page === 0} onClick={() => openPage(view.page - 1)}><ArrowLeft aria-hidden /></Button>
            <span aria-live="polite">{view.page + 1} / {view.pages}</span>
            <Button variant="outline" size="icon" aria-label="다음 페이지" disabled={disabled || !!draftEdges || view.page + 1 === view.pages} onClick={() => openPage(view.page + 1)}><ArrowRight aria-hidden /></Button>
          </nav>
        )}
      </header>
      {view.ocr_status !== "ready" && <Notice tone="warning">이 페이지는 OCR 가림 후보를 얻지 못했습니다. 가릴 영역을 직접 지정하세요.</Notice>}
      {view.ocr_status === "ready" && current.areas.length === 0 && <Notice tone="info">가림 후보가 없습니다. 누락된 값이 있는지 확인하고 필요한 영역을 추가하세요.</Notice>}
      {areaCount >= REGION_LIMIT && <Notice tone="warning">문서당 최대 2,000개 영역을 저장할 수 있습니다. 불필요한 영역을 제거하세요.</Notice>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_13rem]">
        <div role="region" aria-label="스크롤 가능한 페이지 미리보기" tabIndex={0}
          className="max-h-[60vh] min-w-0 overflow-auto rounded bg-card ring-1 ring-border focus-visible:outline-2 focus-visible:outline-ring">
          <div
            className="relative mx-auto cursor-crosshair touch-none select-none"
            style={{ width: zoom === "fit" ? `min(100%, ${55 * view.width / view.height}vh)` : view.width * Number(zoom) / 100 }}
            onPointerDown={(event) => {
              if (!canAdd || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              const start = pointer(event);
              setDrag({ start, end: start });
            }}
            onPointerMove={(event) => {
              if (drag) setDrag({ ...drag, end: pointer(event) });
            }}
            onPointerUp={(event) => {
              if (!drag) return;
              const bounds = rectangle(drag.start, pointer(event));
              if (bounds[2] - bounds[0] >= 20 && bounds[3] - bounds[1] >= 20) add(bounds);
              setDrag(null);
            }}
            onPointerCancel={() => setDrag(null)}
          >
            <img className="block w-full" src={`data:image/jpeg;base64,${view.preview}`} alt={`검토용 원본 ${view.page + 1}페이지`} draggable={false} />
            {current.areas.map(({ bounds }, index) => (
              <span key={index} aria-hidden className={`pointer-events-none absolute border-2 ${selected === index ? "border-blue-400 bg-blue-600/30" : "border-amber-500 bg-black/35"}`} style={position(bounds)} />
            ))}
            {draft && <span aria-hidden className="pointer-events-none absolute border-2 border-blue-400 bg-blue-600/20" style={position(draft)} />}
          </div>
        </div>
        <div className="min-w-0 space-y-2">
          <Button variant="outline" disabled={!canAdd} onClick={() => add([2500, 4000, 7500, 6000])}><Plus aria-hidden /> 영역 추가</Button>
          <p className="text-meta text-muted-foreground">끌어서 영역을 추가하거나 수치로 조정하세요. 저장하면 지정한 영역은 검게 가려집니다.</p>
          <ul className="max-h-48 space-y-1 overflow-auto" aria-label="이 페이지의 가림 영역">
            {current.areas.map(({ kind }, index) => (
              <li key={index}>
                <Button variant={selected === index ? "secondary" : "ghost"} aria-pressed={selected === index}
                  className="w-full justify-start" disabled={disabled || !!draftEdges} onClick={() => selectArea(index)}>
                  {index + 1}. {LABELS[kind] ?? "OCR 후보"}
                </Button>
              </li>
            ))}
          </ul>
          {area && selected !== null && edgeValues && (
            <fieldset className="grid grid-cols-2 gap-2" disabled={disabled}>
              <legend className="text-meta text-muted-foreground">영역 경계 (%)</legend>
              {EDGE_LABELS.map((label, index) => (
                <label key={label} className="min-w-0 text-meta">
                  {label}
                  <input type="number" min={0} max={100} step={0.01} className="block w-full rounded border border-input bg-card px-1.5 py-1"
                    aria-invalid={invalidEdit} aria-describedby={invalidEdit ? "media-boundary-error" : undefined}
                    value={edgeValues[index]} onChange={({ target }) => {
                      const next = [...edgeValues];
                      next[index] = target.value;
                      setDraftEdges(next);
                    }} />
                </label>
              ))}
              {invalidEdit && <p id="media-boundary-error" role="alert" className="col-span-2 text-meta text-status-danger">0~100 사이에서 너비와 높이가 있는 영역을 입력하세요.</p>}
              {proposed && (
                <>
                  <Button variant="outline" size="compact" disabled={invalidEdit} onClick={() => {
                    editAreas(current.areas.map((entry, i) => i === selected ? { ...entry, bounds: proposed } : entry));
                    setDraftEdges(null);
                  }}>경계 적용</Button>
                  <Button variant="ghost" size="compact" onClick={() => setDraftEdges(null)}>변경 취소</Button>
                </>
              )}
              <Button variant="outline" className="col-span-2" disabled={!!draftEdges} onClick={() => {
                editAreas(current.areas.filter((_, index) => index !== selected));
                selectArea(null);
              }}>선택 영역 제거</Button>
            </fieldset>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={disabled || current.confirmed || !!draftEdges} onClick={() => setReview((previous) => ({
          ...previous, pages: { ...previous.pages, [view.page]: { ...current, confirmed: true } },
        }))}>{current.confirmed ? "이 페이지 확인됨" : "이 페이지 확인"}</Button>
        {onSave && <Button size="decision" disabled={disabled || !!draftEdges || checked.length !== view.pages || !regions.length || regions.length > REGION_LIMIT}
          onClick={() => onSave({ source_digest: review.digest, reviewed_pages: checked, regions })}>가려서 저장</Button>}
        {onExport && <Button size="decision" disabled={disabled || !current.confirmed || !!draftEdges}
          onClick={() => onExport({ page: view.page, digest: review.digest, bounds: current.areas.map(({ bounds }) => bounds) })}>
          검토한 페이지 JPEG 저장
        </Button>}
      </div>
    </section>
  );
}
