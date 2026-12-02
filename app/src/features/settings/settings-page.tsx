import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ArrowLeft, Braces, Database, FileText, Sheet, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { StoreView } from "@/features/store/store-view";
import { DictionaryEditor } from "@/features/text/dictionary-editor";
import type { SidecarView } from "@/lib/useSidecar";
import { cn } from "@/lib/utils";
import { MAX_XLSX_ROWS, validHeaderRows, type Preferences, type Theme, type XlsxEngine } from "./preferences";

const SECTIONS = [
  { id: "general", label: "일반", icon: SlidersHorizontal },
  { id: "text", label: "텍스트", icon: FileText },
  { id: "xlsx", label: "XLSX", icon: Sheet },
  { id: "csv", label: "CSV", icon: Braces },
  { id: "storage", label: "저장소·엔진", icon: Database },
] as const;

export type SettingsSection = typeof SECTIONS[number]["id"];

const CONTROL = "min-h-11 w-full rounded-md border border-input bg-card px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto";
const CARD = "divide-y divide-workspace-divider rounded-card border border-border bg-card";

type Props = {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onBack: () => void;
  preferences: Preferences;
  onChange: Dispatch<SetStateAction<Preferences>>;
  saveFailed: boolean;
  dictionary: readonly string[];
  dictionaryAvailable: boolean | null;
  onApplyDictionary: (terms: string[]) => void;
  sidecar: SidecarView;
};

export function SettingsPage({
  section, onSectionChange, onBack, preferences, onChange, saveFailed,
  dictionary, dictionaryAvailable, onApplyDictionary, sidecar,
}: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const sidebarOnRight = preferences.settingsSidebar === "right";

  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section]);

  function updateXlsx(patch: Partial<Preferences["xlsx"]>) {
    onChange((current) => ({ ...current, xlsx: { ...current.xlsx, ...patch } }));
  }

  return (
    <main aria-labelledby="settings-title" className={cn(
      "grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]",
      sidebarOnRight ? "md:grid-cols-[minmax(0,1fr)_13rem]" : "md:grid-cols-[13rem_minmax(0,1fr)]",
    )}>
      <aside className={cn(
        "min-w-0 border-b border-workspace-divider bg-background p-3 md:row-start-1 md:border-b-0",
        sidebarOnRight ? "md:col-start-2 md:border-l" : "md:col-start-1 md:border-r",
      )}>
        <Button variant="ghost" className="min-h-11 justify-start px-2" onClick={onBack}>
          <ArrowLeft aria-hidden />
          작업으로 돌아가기
        </Button>
        <h1 id="settings-title" ref={title} tabIndex={-1} className="px-2 pt-3 pb-2 font-display text-title focus-visible:outline-2 focus-visible:outline-ring md:pt-6">설정</h1>
        <nav aria-label="설정 영역" className="flex flex-wrap gap-1 md:flex-col">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => onSectionChange(id)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                section === id ? "bg-accent font-semibold text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              {label}
            </button>
          ))}
        </nav>
      </aside>

      <div ref={content} className={cn(
        "min-h-0 min-w-0 overflow-auto bg-card md:row-start-1",
        sidebarOnRight ? "md:col-start-1" : "md:col-start-2",
      )}>
        <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-8 sm:py-8">
          {saveFailed && <div role="status"><Notice tone="warning">설정을 저장할 수 없습니다. 변경 사항은 앱을 닫기 전까지 적용됩니다.</Notice></div>}
          {section === "general" && (
            <SettingsGroup title="일반">
              <label className="setting-row">
                <SettingLabel title="테마" description="앱의 색상 모드를 선택합니다." />
                <select className={CONTROL} value={preferences.theme} onChange={(event) => {
                  const theme = event.target.value as Theme;
                  onChange((current) => ({ ...current, theme }));
                }}>
                  <option value="system">시스템 설정</option>
                  <option value="light">라이트</option>
                  <option value="dark">다크</option>
                </select>
              </label>
              <label className="setting-row">
                <SettingLabel title="설정 메뉴 위치" description="좁은 창에서는 메뉴가 위에 표시됩니다." />
                <select className={CONTROL} value={preferences.settingsSidebar} onChange={({ target }) => {
                  const settingsSidebar = target.value === "right" ? "right" : "left";
                  onChange((current) => ({ ...current, settingsSidebar }));
                }}>
                  <option value="left">왼쪽</option>
                  <option value="right">오른쪽</option>
                </select>
              </label>
            </SettingsGroup>
          )}
          {section === "text" && (
            <SettingsGroup title="탐지">
              <label className="setting-row">
                <SettingLabel title="자동 탐지" description="텍스트를 입력할 때 가릴 후보를 표시합니다." />
                <span className="flex size-11 shrink-0 items-center justify-center">
                  <input type="checkbox" className="size-5 accent-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                    checked={preferences.autoDetect} onChange={(event) => {
                      const autoDetect = event.target.checked;
                      onChange((current) => ({ ...current, autoDetect }));
                    }} />
                </span>
              </label>
              <label className="setting-row">
                <SettingLabel title="한국 금융정보 확장 탐지"
                  description="국내 계좌·카드 번호를 더 넓게 탐지합니다. 텍스트, XLSX의 탐지한 값 모드, PDF·이미지의 AI용 텍스트에 적용됩니다." />
                <span className="flex size-11 shrink-0 items-center justify-center">
                  <input type="checkbox" className="size-5 accent-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                    checked={preferences.koreanFinance} onChange={({ target }) => {
                      const koreanFinance = target.checked;
                      onChange((current) => ({ ...current, koreanFinance }));
                    }} />
                </span>
              </label>
              <div className="setting-row">
                <SettingLabel title="가릴 단어" description="세션 사전은 텍스트에 적용되며 앱을 닫으면 비워집니다." />
                <DictionaryEditor available={dictionaryAvailable} terms={dictionary} onApply={onApplyDictionary} />
              </div>
            </SettingsGroup>
          )}
          {section === "xlsx" && (
            <SettingsGroup title="XLSX" description="파일 작업대의 XLSX 기본값입니다. 각 파일에서 따로 바꿀 수 있습니다.">
              <label className="setting-row">
                <SettingLabel title="기본 엔진" description={preferences.xlsx.engine === "umya" && !sidecar.capabilities?.formats.xlsx_umya
                  ? "umya를 사용할 수 없는 동안 파일 작업대는 openpyxl을 사용합니다."
                  : "값이 있는 모든 셀 가리기는 openpyxl에서 지원합니다."} />
                <select className={CONTROL} value={preferences.xlsx.engine} onChange={(event) => {
                  const engine = event.target.value as XlsxEngine;
                  onChange((current) => ({
                    ...current,
                    xlsx: { ...current.xlsx, engine, mode: engine === "umya" && current.xlsx.mode === "all_cells" ? "pii" : current.xlsx.mode },
                  }));
                }}>
                  <option value="openpyxl">openpyxl</option>
                  <option value="umya" disabled={!sidecar.capabilities?.formats.xlsx_umya}>umya{!sidecar.capabilities?.formats.xlsx_umya && " (사용 불가)"}</option>
                </select>
              </label>
              <label className="setting-row">
                <SettingLabel title="기본 가리기 방식" />
                <select className={CONTROL} value={preferences.xlsx.mode} onChange={(event) => updateXlsx({ mode: event.target.value as Preferences["xlsx"]["mode"] })}>
                  <option value="pii">탐지한 값</option>
                  <option value="all">모든 텍스트 셀</option>
                  <option value="all_cells" disabled={preferences.xlsx.engine === "umya"}>값이 있는 모든 셀</option>
                </select>
              </label>
              <HeaderRows value={preferences.xlsx.headerRows} onChange={(headerRows) => updateXlsx({ headerRows })} />
            </SettingsGroup>
          )}
          {section === "csv" && (
            <SettingsGroup title="CSV" description="파일 작업대의 CSV 기본값입니다. 각 파일에서 따로 바꿀 수 있습니다.">
              <label className="setting-row">
                <SettingLabel title="첫 행은 헤더" />
                <span className="flex size-11 shrink-0 items-center justify-center">
                  <input type="checkbox" className="size-5 accent-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                    checked={preferences.csv.header} onChange={(event) => {
                      const header = event.target.checked;
                      onChange((current) => ({ ...current, csv: { ...current.csv, header } }));
                    }} />
                </span>
              </label>
              <label className="setting-row">
                <SettingLabel title="기본 가리기 방식" />
                <select className={CONTROL} value={preferences.csv.mode} onChange={(event) => {
                  const mode = event.target.value === "all" ? "all" : "pii";
                  onChange((current) => ({ ...current, csv: { ...current.csv, mode } }));
                }}>
                  <option value="pii">탐지한 값</option>
                  <option value="all">모든 텍스트 셀</option>
                </select>
              </label>
            </SettingsGroup>
          )}
          {section === "storage" && <StoreView sidecar={sidecar} />}
        </div>
      </div>
    </main>
  );
}

function SettingsGroup({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-5">
      <header className="space-y-1">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        {description && <p className="text-muted-foreground">{description}</p>}
      </header>
      <div className={CARD}>{children}</div>
    </section>
  );
}

function SettingLabel({ title, description }: { title: string; description?: string }) {
  return (
    <span className="min-w-0 grow">
      <span className="block font-medium">{title}</span>
      {description && <span className="mt-1 block text-meta text-muted-foreground">{description}</span>}
    </span>
  );
}

function HeaderRows({ value, onChange }: { value: number; onChange: (rows: number) => void }) {
  const [invalidDraft, setInvalidDraft] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <label className="setting-row">
        <SettingLabel title="헤더 행 수" description="0이면 첫 행도 가립니다." />
        <input
          className={cn(CONTROL, "sm:w-32")}
          type="number"
          min={0}
          max={MAX_XLSX_ROWS}
          step={1}
          aria-invalid={invalidDraft !== null}
          aria-describedby={invalidDraft !== null ? "header-rows-error" : undefined}
          value={invalidDraft ?? value}
          onChange={({ target }) => {
            if (validHeaderRows(target.valueAsNumber)) {
              setInvalidDraft(null);
              onChange(target.valueAsNumber);
            } else {
              setInvalidDraft(target.value);
            }
          }}
        />
      </label>
      {invalidDraft !== null && (
        <p id="header-rows-error" role="alert" className="px-4 pb-4 text-meta text-status-danger">0부터 1,048,576 사이의 정수를 입력하세요. 이전 설정이 유지됩니다.</p>
      )}
    </div>
  );
}
