import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { describeError } from "@/lib/errors";
import type { Capabilities } from "@/lib/rpc";
import type { SidecarView } from "@/lib/useSidecar";

const FORMATS: [keyof Capabilities["formats"], string][] = [
  ["text", "텍스트"],
  ["docx", "DOCX"],
  ["hwpx", "HWPX"],
  ["xlsx", "XLSX"],
  ["xlsx_umya", "XLSX 서식 유지 엔진"],
  ["csv", "CSV"],
  ["markdown", "Markdown"],
  ["image", "이미지 영역 가리기"],
];

const FEATURES: [keyof Capabilities["features"], string][] = [
  ["encryption", "키셋 암호화 (AES-256-GCM)"],
  ["dictionary", "사전 단어 탐지"],
  ["korean_polish", "한국어 문법 보정 (Kiwi)"],
  ["rocksdb", "RocksDB 저장소"],
];

export function StoreView({ sidecar }: { sidecar: SidecarView }) {
  const { status, capabilities, error } = sidecar;
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-3xl space-y-8 px-6 py-8">
        <header className="space-y-1">
          <h1 className="font-display text-title">키셋 저장소와 엔진</h1>
          <p className="text-muted-foreground">원문은 이 기기의 암호화된 키셋 저장소에만 남고, 앱은 네트워크를 사용하지 않습니다.</p>
        </header>

        {error && (
          <div className="space-y-3 rounded-card border border-border bg-card p-4">
            <Notice tone="danger" className="text-body">
              {describeError(error)}
            </Notice>
            <p className="font-mono text-meta text-muted-foreground">{error.code}</p>
            <Button variant="outline" onClick={sidecar.retry}>
              다시 연결
            </Button>
          </div>
        )}

        <Section title="키셋 저장소">
          <Row label="위치">
            <span className="font-mono text-meta break-all select-text">{status?.store_path ?? "확인 중…"}</span>
          </Row>
          <Row label="암호화">AES-256-GCM, 32바이트 키</Row>
          <Row label="키 위치">
            {status?.key_source === "ephemeral"
              ? "테스트용 임시 키 · 앱을 닫으면 사라지고 이 프로필의 키셋도 복원할 수 없습니다"
              : "macOS 키체인 · 키를 잃으면 이 저장소의 키셋을 복원할 수 없습니다"}
          </Row>
          <Row label="상태">{sidecar.state === "ready" ? "열림" : sidecar.state === "starting" ? "여는 중…" : "열지 못함"}</Row>
        </Section>

        <Section title="엔진">
          <Row label="veilkit">{capabilities?.veilkit ?? "—"}</Row>
          <Row label="Python">{capabilities?.python ?? "—"}</Row>
        </Section>

        <Section title="형식" note="파일과 벌크 화면은 다음 단계에서 열립니다. 설치된 형식만 사용할 수 있습니다.">
          {FORMATS.map(([key, label]) => (
            <Row key={key} label={label}>
              <Availability value={capabilities?.formats[key]} />
            </Row>
          ))}
        </Section>

        <Section title="기능">
          {FEATURES.map(([key, label]) => (
            <Row key={key} label={label}>
              <Availability value={capabilities?.features[key]} />
            </Row>
          ))}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-heading">{title}</h2>
      {note && <p className="text-meta text-muted-foreground">{note}</p>}
      <dl className="divide-y divide-workspace-divider rounded-card border border-border bg-card">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[12rem_1fr] gap-4 px-4 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Availability({ value }: { value: boolean | undefined }) {
  if (value === undefined) return <span className="text-muted-foreground">—</span>;
  return value ? <Notice tone="success">설치됨</Notice> : <Notice tone="info">설치되지 않음</Notice>;
}
