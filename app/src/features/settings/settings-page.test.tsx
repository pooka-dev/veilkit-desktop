// @vitest-environment jsdom

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app";
import { DEFAULT_PREFERENCES, PREFERENCES_KEY } from "./preferences";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const invokeMock = vi.mocked(invoke);

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(listen).mockResolvedValue(() => {});
  invokeMock.mockImplementation(async (command, args) => {
    switch (command) {
      case "rpc":
        if ("method" in (args ?? {}) && (args as { method: string }).method === "detect") return { matches: [] };
        return {
          veilkit: "0.1.0", python: "3.12", store_open: true,
          formats: { text: true, xlsx: true, xlsx_umya: false, csv: true },
          features: { dictionary: true },
        };
      case "app_status":
        return { state: "ready", key_source: "ephemeral", store_path: "/tmp/test-keysets" };
      case "pick_file":
        return { id: "chosen-xlsx", name: "synthetic.xlsx", format: "xlsx" };
      case "process_file":
        return { name: "masked.xlsx", keyset_id: "a".repeat(32), format: "xlsx" };
      default:
        throw new Error("Unexpected test command");
    }
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.resetAllMocks();
  vi.useRealTimers();
});

const section = (name: string) => screen.getByRole("navigation", { name: "설정 영역" }).querySelector("button[aria-current=page]")?.textContent === name;
const button = (name: string) => screen.getByRole("button", { name });
const settingsNav = () => within(screen.getByRole("navigation", { name: "설정 영역" }));
const go = (name: string) => fireEvent.click(settingsNav().getByRole("button", { name }));
const saved = () => JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? "{}");

describe("app settings", () => {
  it("persists independent areas, keeps the text draft and restores focus", async () => {
    const { unmount } = render(<App />);
    await screen.findByText(/준비됨/);
    const draft = screen.getByRole<HTMLInputElement>("textbox", { name: "가릴 텍스트" });
    fireEvent.change(draft, { target: { value: "synthetic draft" } });
    draft.focus();

    fireEvent.keyDown(draft, { key: ",", metaKey: true });
    expect(section("일반")).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "설정" }));
    fireEvent.change(screen.getByRole("combobox", { name: /^테마/ }), { target: { value: "dark" } });
    expect(document.documentElement.dataset.theme).toBe("dark");

    go("텍스트");
    fireEvent.click(screen.getByRole("checkbox", { name: /^자동 탐지/ }));
    go("XLSX");
    fireEvent.change(screen.getByRole("combobox", { name: "기본 가리기 방식" }), { target: { value: "all_cells" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /^헤더 행 수/ }), { target: { value: "0" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /^헤더 행 수/ }), { target: { value: "-1" } });
    expect(screen.getByRole("alert").textContent).toContain("이전 설정이 유지됩니다");

    go("CSV");
    fireEvent.click(screen.getByRole("checkbox", { name: "첫 행은 헤더" }));
    fireEvent.change(screen.getByRole("combobox", { name: "기본 가리기 방식" }), { target: { value: "all" } });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(draft));
    expect(draft.value).toBe("synthetic draft");
    const direction = screen.getByRole("radio", { name: "가리기" });
    direction.focus();
    fireEvent.keyDown(direction, { key: ",", ctrlKey: true });
    fireEvent.click(button("작업으로 돌아가기"));
    await waitFor(() => expect(document.activeElement).toBe(direction));
    expect(saved()).toEqual({
      theme: "dark", settingsSidebar: "left", autoDetect: false, koreanFinance: false,
      xlsx: { engine: "openpyxl", mode: "all_cells", headerRows: 0 },
      csv: { header: false, mode: "all" },
    });

    unmount();
    render(<App />);
    await screen.findByText(/준비됨/);
    expect(document.documentElement.dataset.theme).toBe("dark");
    const nextDraft = screen.getByRole<HTMLInputElement>("textbox", { name: "가릴 텍스트" });
    expect(nextDraft.value).toBe("");
    invokeMock.mockClear();
    vi.useFakeTimers();
    fireEvent.change(nextDraft, { target: { value: "manual@example.org" } });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(invokeMock).not.toHaveBeenCalled();
    vi.useRealTimers();
    fireEvent.click(button("탐지 실행"));
    await screen.findByText("탐지 0건");
    expect(invokeMock).toHaveBeenCalledWith("rpc", expect.objectContaining({ method: "detect" }));
  });

  it("persists the finance option and applies it to detection and XLSX masking requests", async () => {
    const { unmount } = render(<App />);
    await screen.findByText(/준비됨/);
    fireEvent.click(button("설정"));
    go("텍스트");
    const financeSetting = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /^한국 금융정보 확장 탐지/ });
    expect(financeSetting().checked).toBe(false);
    fireEvent.click(financeSetting());
    expect(saved().koreanFinance).toBe(true);

    unmount();
    expect(saved().koreanFinance).toBe(true);
    render(<App />);
    await screen.findByText(/준비됨/);
    fireEvent.click(button("설정"));
    go("텍스트");
    expect(financeSetting().checked).toBe(true);
    fireEvent.click(button("작업으로 돌아가기"));
    const text = "이체 119-77-123456 국민인가요?";
    fireEvent.change(screen.getByRole("textbox", { name: "가릴 텍스트" }), { target: { value: text } });
    await screen.findByText("탐지 0건");
    expect(invokeMock).toHaveBeenCalledWith("rpc", {
      method: "detect", params: { text, dictionary: [], korean_finance: true },
    });

    fireEvent.click(button("파일"));
    fireEvent.click(button("파일 선택"));
    await screen.findByText("synthetic.xlsx");
    fireEvent.click(button("가려서 저장"));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("process_file", {
      inputId: "chosen-xlsx",
      operation: { kind: "mask", options: expect.objectContaining({ mode: "pii", korean_finance: true }) },
    }));
  });

  it("moves the settings menu without remounting and restores the stored side", async () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: "dark" }));
    const { unmount } = render(<App />);
    await screen.findByText(/준비됨/);
    fireEvent.click(button("설정"));
    const position = screen.getByRole<HTMLSelectElement>("combobox", { name: /^설정 메뉴 위치/ });
    const navigation = screen.getByRole("navigation", { name: "설정 영역" });
    expect(position.value).toBe("left");
    position.focus();
    fireEvent.change(position, { target: { value: "right" } });
    expect(document.activeElement).toBe(position);
    expect(screen.getByRole("navigation", { name: "설정 영역" })).toBe(navigation);
    expect(saved()).toMatchObject({ theme: "dark", settingsSidebar: "right" });

    unmount();
    render(<App />);
    await screen.findByText(/준비됨/);
    fireEvent.click(button("설정"));
    const restoredPosition = screen.getByRole<HTMLSelectElement>("combobox", { name: /^설정 메뉴 위치/ });
    expect(restoredPosition.value).toBe("right");
    fireEvent.change(restoredPosition, { target: { value: "left" } });
    expect(saved().settingsSidebar).toBe("left");
  });

  it("applies changed XLSX defaults to a selected file and keeps explicit task scope out of storage", async () => {
    render(<App />);
    await screen.findByText(/준비됨/);
    fireEvent.click(button("파일"));
    fireEvent.click(button("파일 선택"));
    await screen.findByText("synthetic.xlsx");
    fireEvent.change(screen.getByLabelText("시트 이름 (비우면 전체)"), { target: { value: "Synthetic sheet" } });
    fireEvent.click(button("기본값 설정"));
    expect(section("XLSX")).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: "기본 가리기 방식" }), { target: { value: "all_cells" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /^헤더 행 수/ }), { target: { value: "0" } });
    fireEvent.click(button("작업으로 돌아가기"));
    expect(screen.getByText("synthetic.xlsx")).toBeInTheDocument();
    fireEvent.click(button("가려서 저장"));
    await screen.findByText("masked.xlsx");
    expect(invokeMock).toHaveBeenCalledWith("process_file", {
      inputId: "chosen-xlsx",
      operation: {
        kind: "mask",
        options: { engine: "openpyxl", mode: "all_cells", sheet: "Synthetic sheet", header_rows: 0, rows: undefined, columns: undefined },
      },
    });
    expect(saved().xlsx).toEqual({ engine: "openpyxl", mode: "all_cells", headerRows: 0 });
  });

  it("keeps the file workbench in sync with a native drop received while settings are open", async () => {
    render(<App />);
    await screen.findByText(/준비됨/);
    fireEvent.click(button("파일"));
    fireEvent.click(button("파일 선택"));
    await screen.findByText("synthetic.xlsx");
    fireEvent.click(button("기본값 설정"));
    const listener = vi.mocked(listen).mock.calls.find(([name]) => name === "veilkit-file-drop")?.[1];
    expect(listener).toBeDefined();
    act(() => listener?.({
      event: "veilkit-file-drop", id: 1,
      payload: { Ok: { id: "dropped-xlsx", name: "dropped.xlsx", format: "xlsx" } },
    }));
    fireEvent.click(button("작업으로 돌아가기"));
    expect(screen.getByText("dropped.xlsx")).toBeInTheDocument();
    fireEvent.click(button("가려서 저장"));
    await screen.findByText("masked.xlsx");
    expect(invokeMock).toHaveBeenCalledWith("process_file", expect.objectContaining({ inputId: "dropped-xlsx" }));
  });

  it("recovers safe defaults from invalid stored values", async () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      theme: "unexpected", settingsSidebar: "center", autoDetect: "false",
      xlsx: { mode: "all_cells", engine: "umya", headerRows: -1, sheet: "unrecognized" },
      csv: { mode: "all_cells", header: 0 },
    }));
    render(<App />);
    await screen.findByText(/준비됨/);
    expect(saved()).toEqual({ ...DEFAULT_PREFERENCES, xlsx: { ...DEFAULT_PREFERENCES.xlsx, engine: "umya" } });
  });
});
