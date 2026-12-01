import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Files, FileText, FolderOpen, LoaderCircle, Settings } from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import { BulkWorkbench } from "@/features/bulk/bulk-workbench";
import { FileWorkbench } from "@/features/files/file-workbench";
import { SettingsPage, type SettingsSection } from "@/features/settings/settings-page";
import { usePreferences } from "@/features/settings/preferences";
import { MaskView } from "@/features/text/mask-view";
import { RestoreView } from "@/features/text/restore-view";
import type { Kind, MaskResult } from "@/lib/rpc";
import { useSidecar, type SidecarView } from "@/lib/useSidecar";
import { cn } from "@/lib/utils";

type Screen = "text" | "files" | "bulk";
type Direction = "mask" | "restore";

const DIRECTIONS = [
  { value: "mask", label: "가리기" },
  { value: "restore", label: "복원" },
] as const;

export function App() {
  const sidecar = useSidecar();
  const [screen, setScreen] = useState<Screen>("text");
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const { preferences, setPreferences, saveFailed } = usePreferences();
  const [dictionary, setDictionary] = useState<readonly string[]>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const [direction, setDirection] = useState<Direction>("mask");
  const [restoreInput, setRestoreInput] = useState("");
  // Kinds are known only at masking time; keep them for this run so restored values keep their labels.
  const kinds = useRef(new Map<string, Map<number, Kind>>());
  const ready = sidecar.state === "ready";
  const capabilities = ready ? sidecar.capabilities : null;
  const dictionaryAvailable = ready ? capabilities?.features.dictionary ?? false : null;

  const openSettings = useCallback((section: SettingsSection) => {
    if (!settings) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    setSettings(section);
  }, [settings]);

  const closeSettings = useCallback(() => {
    setSettings(null);
    requestAnimationFrame(() => {
      const target = previousFocus.current;
      if (target?.isConnected && target !== document.body) target.focus();
      if (document.activeElement !== target || target === document.body) settingsButton.current?.focus();
    });
  }, []);

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector("dialog[open]")) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === ",") {
        event.preventDefault();
        if (!settings) openSettings("general");
      } else if (settings && event.key === "Escape") {
        event.preventDefault();
        closeSettings();
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [settings, openSettings, closeSettings]);

  function applyDictionary(terms: string[]) {
    setDictionary((current) =>
      current.length === terms.length && current.every((term, index) => term === terms[index]) ? current : terms,
    );
  }

  const remember = useCallback((result: MaskResult) => {
    if (!result.keyset_id) return;
    const ordinals = new Map<number, Kind>();
    for (const span of result.spans) if (span.kind) ordinals.set(span.ordinal, span.kind);
    kinds.current.set(result.keyset_id, ordinals);
  }, []);
  const kindOf = useCallback((keysetId: string, ordinal: number) => kinds.current.get(keysetId)?.get(ordinal) ?? null, []);

  function sendToRestore(text: string) {
    setRestoreInput(text);
    setDirection("restore");
    // The mask workbench that held focus is now hidden; continue in the restore input.
    requestAnimationFrame(() => document.getElementById("restore-input")?.focus());
  }

  return (
    <div className="grid h-full grid-rows-[auto_1fr]">
      <header className="workspace-toolbar flex min-h-app-toolbar items-center gap-4 bg-background px-4">
        <span className="font-display text-heading">Veilkit</span>
        {screen === "text" && (
          <div hidden={settings !== null}>
            <Segmented label="작업 방향" value={direction} options={DIRECTIONS} onChange={setDirection} />
          </div>
        )}
        <StatusPill sidecar={sidecar} onOpen={() => openSettings("storage")} />
      </header>
      <div hidden={settings !== null} className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-[13rem_minmax(0,1fr)] sm:grid-rows-1">
        <nav aria-label="입력 방식" className="flex flex-wrap gap-0.5 border-b border-workspace-divider bg-background p-2 sm:flex-col sm:border-r sm:border-b-0">
          <NavItem icon={<FileText />} label="텍스트" current={screen === "text"} onSelect={() => setScreen("text")} />
          <NavItem icon={<Files />} label="파일" current={screen === "files"} onSelect={() => setScreen("files")} />
          {capabilities?.features.file_payload_only !== true && <NavItem icon={<FolderOpen />} label="벌크" current={screen === "bulk"} onSelect={() => setScreen("bulk")} />}
          <NavItem buttonRef={settingsButton} icon={<Settings aria-hidden />} label="설정" onSelect={() => openSettings("general")} className="sm:mt-auto" />
        </nav>
        <main className="min-h-0 min-w-0">
          <div hidden={screen !== "text" || direction !== "mask"} className="h-full">
            <MaskView
              ready={ready}
              autoDetect={preferences.autoDetect}
              koreanFinance={preferences.koreanFinance}
              dictionary={dictionary}
              onApplyDictionary={applyDictionary}
              dictionaryAvailable={dictionaryAvailable}
              onDictionaryUnavailable={sidecar.retry}
              refreshCapabilities={sidecar.refreshCapabilities}
              onMasked={remember}
              onSendToRestore={sendToRestore}
            />
          </div>
          <div hidden={screen !== "text" || direction !== "restore"} className="h-full">
            <RestoreView ready={ready} input={restoreInput} onInput={setRestoreInput} kindOf={kindOf} />
          </div>
          {screen === "files" && <FileWorkbench dictionary={dictionary} capabilities={capabilities} preferences={preferences} onOpenSettings={openSettings} />}
          {screen === "bulk" && (capabilities?.features.file_payload_only === true
            ? <p className="p-6 text-muted-foreground">이 Windows 시험 빌드에서는 개별 PDF와 이미지를 사용할 수 있습니다.</p>
            : <BulkWorkbench ready={ready} koreanFinance={preferences.koreanFinance} />)}
        </main>
      </div>
      {settings && (
        <SettingsPage
          section={settings}
          onSectionChange={setSettings}
          onBack={closeSettings}
          preferences={preferences}
          onChange={setPreferences}
          saveFailed={saveFailed}
          dictionary={dictionary}
          dictionaryAvailable={dictionaryAvailable}
          onApplyDictionary={applyDictionary}
          sidecar={sidecar}
        />
      )}
    </div>
  );
}

type NavItemProps = {
  icon: ReactNode;
  label: string;
  current?: boolean;
  onSelect: () => void;
  className?: string;
  buttonRef?: Ref<HTMLButtonElement>;
};

function NavItem({ icon, label, current = false, onSelect, className, buttonRef }: NavItemProps) {
  return (
    <button
      type="button"
      ref={buttonRef}
      aria-current={current ? "page" : undefined}
      onClick={onSelect}
      className={cn(
        "flex min-h-control items-center gap-2 rounded-md px-2.5 text-left [&_svg]:size-4 [&_svg]:shrink-0",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        current ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
        className,
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function StatusPill({ sidecar, onOpen }: { sidecar: SidecarView; onOpen: () => void }) {
  const tone =
    sidecar.state === "ready" ? "text-status-success" : sidecar.state === "failed" ? "text-status-danger" : "text-muted-foreground";
  const label =
    sidecar.state === "ready"
      ? `veilkit ${sidecar.capabilities?.veilkit ?? ""} · 준비됨`
      : sidecar.state === "failed"
        ? "veilkit 연결 안 됨"
        : "veilkit 시작 중…";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "ml-auto inline-flex min-h-control-compact items-center gap-1.5 rounded-full border border-border bg-card px-3 text-meta",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        tone,
      )}
    >
      {sidecar.state === "starting" ? (
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
      ) : (
        <span aria-hidden className="size-2 rounded-full bg-current" />
      )}
      <span aria-live="polite">{label}</span>
    </button>
  );
}
