// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invokeFileCommand } from "@/features/files/file-rpc";
import { BulkWorkbench } from "./bulk-workbench";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@/features/files/file-rpc", () => ({ invokeFileCommand: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("starts a native folder job and routes controls to its current ID", async () => {
  const baseline = {
    id: "job-id", restore: false, total: 3, done: 0, failed: 0, skipped: 0, error: null, issues: [],
  };
  const running = { ...baseline, phase: "running" };
  const paused = { ...baseline, phase: "paused", done: 1 };
  const cancelled = { ...paused, phase: "cancelled" };
  let current: typeof running | null = null;
  vi.mocked(invokeFileCommand).mockImplementation(async (command, args) => {
    if (command === "bulk_status") return current as never;
    if (command === "bulk_pick") return { id: "source-id", folder: true, label: "synthetic-folder" } as never;
    if (command === "bulk_start" || command === "bulk_retry") current = running;
    if (command === "bulk_control") current = args?.action === "pause" ? paused : cancelled;
    return current as never;
  });

  const { rerender } = render(<BulkWorkbench ready koreanFinance />);
  fireEvent.click(screen.getByRole("button", { name: "폴더 선택" }));
  await screen.findByText("synthetic-folder");
  fireEvent.click(screen.getByRole("button", { name: "결과 폴더 선택 후 가리기" }));
  fireEvent.click(await screen.findByRole("button", { name: "일시정지" }));
  await screen.findByRole("button", { name: "계속 처리" });
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  rerender(<BulkWorkbench ready koreanFinance={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "남은 파일 다시 처리" }));
  await screen.findByRole("button", { name: "일시정지" });

  expect(invokeFileCommand).toHaveBeenCalledWith("bulk_start", { inputId: "source-id", restore: false, koreanFinance: true });
  expect(invokeFileCommand).toHaveBeenCalledWith("bulk_control", { jobId: "job-id", action: "pause" });
  expect(invokeFileCommand).toHaveBeenCalledWith("bulk_control", { jobId: "job-id", action: "cancel" });
  expect(invokeFileCommand).toHaveBeenCalledWith("bulk_retry", { jobId: "job-id" });
});
