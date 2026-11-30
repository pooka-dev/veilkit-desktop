// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Capabilities } from "@/lib/rpc";
import { FileWorkbench } from "./file-workbench";
import { listenForFileDrop, pickFile, processFile } from "./file-rpc";

vi.mock("./file-rpc", () => ({
  pickFile: vi.fn(),
  processFile: vi.fn(),
  listenForFileDrop: vi.fn(),
}));

const capabilities: Capabilities = {
  veilkit: "0.1.0", python: "3.12.12", store_open: true,
  limits: { text_chars: 8 * 1024 * 1024, file_bytes: 16 * 1024 * 1024 },
  formats: { text: true, csv: true, markdown: true, xlsx: true, xlsx_umya: false, docx: false, hwpx: true, image: false },
  features: { encryption: true, dictionary: false, korean_polish: false, rocksdb: false },
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("file workbench", () => {
  it("masks CSV with the selected scope and retains the header choice and keyset for restore", async () => {
    vi.mocked(listenForFileDrop).mockResolvedValue(() => {});
    vi.mocked(pickFile)
      .mockResolvedValueOnce({ id: "source-id", format: "csv", name: "sample.csv" })
      .mockResolvedValueOnce({ id: "masked-id", format: "csv", name: "masked.csv" });
    const keyset = "a".repeat(32);
    vi.mocked(processFile)
      .mockResolvedValueOnce({ name: "masked.csv", format: "csv", keyset_id: keyset, verified: true })
      .mockResolvedValueOnce({ name: "restored.csv", format: "csv", keyset_id: keyset });

    render(<FileWorkbench capabilities={capabilities} />);
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    await screen.findByText("sample.csv");
    fireEvent.click(screen.getByLabelText("첫 행은 헤더"));
    fireEvent.change(screen.getByLabelText("열 범위 (비우면 전체)"), { target: { value: "2-4" } });
    fireEvent.click(screen.getByRole("button", { name: "가려서 저장" }));
    await screen.findByText(/복원본과 원본 바이트 일치/);
    expect(processFile).toHaveBeenNthCalledWith(1, "source-id", {
      kind: "mask", options: { header: false, mode: "pii", columns: [2, 4] },
    });

    fireEvent.click(screen.getByRole("button", { name: "복원으로 전환" }));
    expect((screen.getByLabelText("키셋 ID") as HTMLInputElement).value).toBe(keyset);
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    await screen.findByText("masked.csv");
    fireEvent.click(screen.getByRole("button", { name: "복원해서 저장" }));
    await screen.findByText("restored.csv");
    expect(processFile).toHaveBeenNthCalledWith(2, "masked-id", {
      kind: "restore", options: { header: false }, keyset_id: keyset,
    });
  });

  it("shows unsupported formats and fixed limit errors from the shell", async () => {
    vi.mocked(listenForFileDrop).mockResolvedValue(() => {});
    vi.mocked(pickFile).mockResolvedValue({ id: "source-id", format: "docx", name: "sample.docx" });
    render(<FileWorkbench capabilities={capabilities} />);
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    await screen.findByText(/필요한 구성 요소가 없습니다/);
    expect(screen.getByRole("button", { name: "가려서 저장" })).toBeDisabled();

    vi.mocked(pickFile).mockRejectedValue({ code: "FILE_TOO_LARGE", message: "fixed" });
    fireEvent.click(screen.getByRole("button", { name: "파일 변경" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/16 MiB/));
    expect(processFile).not.toHaveBeenCalled();
  });
});
