// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "@/features/settings/preferences";
import type { Capabilities } from "@/lib/rpc";
import { FileWorkbench } from "./file-workbench";
import { exportPayloadImage, listenForFileDrop, pickFile, preparePayload, previewMedia, processFile, restorePayload } from "./file-rpc";

vi.mock("./file-rpc", () => ({
  pickFile: vi.fn(),
  processFile: vi.fn(),
  previewMedia: vi.fn(),
  preparePayload: vi.fn(),
  restorePayload: vi.fn(),
  exportPayloadImage: vi.fn(),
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

  it("uses the masking options for the restore handoff without pinning future defaults", async () => {
    vi.mocked(listenForFileDrop).mockResolvedValue(() => {});
    vi.mocked(pickFile)
      .mockResolvedValueOnce({ id: "original", format: "csv", name: "synthetic.csv" })
      .mockResolvedValueOnce({ id: "protected", format: "csv", name: "protected.csv" });
    const keyset = "a".repeat(32);
    vi.mocked(processFile)
      .mockResolvedValueOnce({ name: "protected.csv", format: "csv", keyset_id: keyset })
      .mockResolvedValueOnce({ name: "restored.csv", format: "csv", keyset_id: keyset })
      .mockResolvedValueOnce({ name: "protected-again.csv", format: "csv", keyset_id: keyset });

    const { rerender } = render(<FileWorkbench capabilities={capabilities} />);
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    await screen.findByText("synthetic.csv");
    fireEvent.click(screen.getByRole("button", { name: "가려서 저장" }));
    await screen.findByText("protected.csv");

    const preferences = { ...DEFAULT_PREFERENCES, csv: { ...DEFAULT_PREFERENCES.csv, header: false } };
    rerender(<FileWorkbench capabilities={capabilities} preferences={preferences} />);
    fireEvent.click(screen.getByRole("button", { name: "복원으로 전환" }));
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    await screen.findByText("protected.csv");
    fireEvent.click(screen.getByRole("button", { name: "복원해서 저장" }));
    await screen.findByText("restored.csv");
    expect(processFile).toHaveBeenNthCalledWith(2, "protected", {
      kind: "restore", options: { header: true }, keyset_id: keyset,
    });

    fireEvent.click(screen.getByRole("radio", { name: "가리기" }));
    fireEvent.click(screen.getByRole("button", { name: "가려서 저장" }));
    await screen.findByText("protected-again.csv");
    expect(processFile).toHaveBeenNthCalledWith(3, "protected", {
      kind: "mask", options: { header: false, mode: "pii", columns: undefined },
    });
  });

  it("saves only edited PDF regions after every page has been reviewed", async () => {
    vi.mocked(listenForFileDrop).mockResolvedValue(() => {});
    vi.mocked(pickFile).mockResolvedValue({ id: "pdf-id", format: "pdf", name: "sample.pdf" });
    const view = {
      pages: 2, width: 500, height: 600, preview: "synthetic", source_digest: "a".repeat(64),
      ocr_status: "ready" as const,
    };
    vi.mocked(previewMedia)
      .mockResolvedValueOnce({ ...view, page: 0, regions: [{ kind: "EMAIL", bounds: [1000, 2000, 3000, 4000] }] })
      .mockResolvedValueOnce({ ...view, page: 1, regions: [] });
    vi.mocked(processFile).mockResolvedValue({ name: "masked.pdf", format: "pdf", keyset_id: "b".repeat(32) });

    render(<FileWorkbench capabilities={{ ...capabilities, formats: { ...capabilities.formats, pdf: true } }} />);
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    fireEvent.click(await screen.findByRole("button", { name: "파일 가리기" }));
    fireEvent.click(screen.getByRole("button", { name: "가림 영역 검토" }));
    await screen.findByRole("img", { name: "검토용 원본 1페이지" });
    fireEvent.click(screen.getByRole("button", { name: "1. 이메일" }));
    fireEvent.change(screen.getByLabelText("왼쪽"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "경계 적용" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "이 페이지 확인" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "다음 페이지" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("왼쪽"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "경계 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "이 페이지 확인" }));
    expect(screen.getByRole("button", { name: "가려서 저장" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    await screen.findByRole("img", { name: "검토용 원본 2페이지" });
    fireEvent.click(screen.getByRole("button", { name: "영역 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 영역 제거" }));
    fireEvent.click(screen.getByRole("button", { name: "이 페이지 확인" }));
    fireEvent.click(screen.getByRole("button", { name: "가려서 저장" }));
    await screen.findByText("masked.pdf");
    expect(processFile).toHaveBeenCalledWith("pdf-id", {
      kind: "mask", options: {
        source_digest: "a".repeat(64),
        reviewed_pages: [0, 1],
        regions: [{ page: 0, bounds: [1200, 2000, 3000, 4000] }],
      },
    });
  });

  it("starts Windows media in text mode and requires fresh review after editing or before JPEG export", async () => {
    vi.mocked(listenForFileDrop).mockResolvedValue(() => {});
    vi.mocked(pickFile).mockResolvedValue({ id: "pdf-id", format: "pdf", name: "synthetic.pdf" });
    vi.mocked(preparePayload).mockResolvedValue({
      id: "draft-id", text: "담당: [이메일_1]", pages: ["text", "unavailable"], substitutions: 1, recommended: "image",
    });
    vi.mocked(restorePayload).mockResolvedValue({ text: "sample@example.org", restored: 1 });
    vi.mocked(previewMedia).mockResolvedValue({
      page: 0, pages: 2, width: 500, height: 600, preview: "synthetic", source_digest: "a".repeat(64),
      ocr_status: "unavailable", regions: [],
    });
    vi.mocked(exportPayloadImage).mockResolvedValue("veilkit-page-1.jpg");
    const windowsCapabilities = {
      ...capabilities, formats: { ...capabilities.formats, pdf: true },
      features: { ...capabilities.features, file_payload_only: true },
    };
    const fileWorkbench = (koreanFinance: boolean) => <FileWorkbench dictionary={["합성 이름"]}
      preferences={{ ...DEFAULT_PREFERENCES, koreanFinance }} capabilities={windowsCapabilities} />;
    const { rerender } = render(fileWorkbench(false));
    fireEvent.click(screen.getByRole("button", { name: "파일 선택" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "표시된 내용만 OCR" }));
    fireEvent.click(await screen.findByRole("button", { name: "텍스트 추출" }));
    const editor = await screen.findByRole("textbox", { name: "공유할 텍스트" });
    expect(preparePayload).toHaveBeenCalledWith("pdf-id", ["합성 이름"], true, false);
    expect(screen.getByText(/일부 페이지에서/)).toBeTruthy();
    const copy = screen.getByRole("button", { name: "검토한 텍스트 복사" });
    expect(copy).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /남아 있는 개인정보/ }));
    expect(copy).not.toBeDisabled();
    rerender(fileWorkbench(true));
    expect(copy).toBeDisabled();
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "표시된 내용만 OCR" }).checked).toBe(true);
    fireEvent.change(editor, { target: { value: "[이메일_1]에게 문의" } });
    expect(copy).toBeDisabled();

    fireEvent.click(screen.getByText("AI 응답 복원"));
    fireEvent.change(screen.getByRole("textbox", { name: "AI 응답" }), { target: { value: "[이메일_1]" } });
    fireEvent.click(screen.getByRole("button", { name: "응답 복원" }));
    expect((await screen.findByRole("textbox", { name: "복원된 응답" }) as HTMLTextAreaElement).value).toBe("sample@example.org");
    expect(restorePayload).toHaveBeenCalledWith("draft-id", "[이메일_1]");
    fireEvent.click(screen.getByRole("button", { name: "다시 추출" }));
    await screen.findByRole("textbox", { name: "공유할 텍스트" });
    expect(preparePayload).toHaveBeenLastCalledWith("pdf-id", ["합성 이름"], true, true);

    fireEvent.click(screen.getByRole("button", { name: "레이아웃 검토" }));
    fireEvent.click(screen.getByRole("button", { name: "가림 영역 검토" }));
    await screen.findByRole("img", { name: "검토용 원본 1페이지" });
    const save = screen.getByRole("button", { name: "검토한 페이지 JPEG 저장" });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "이 페이지 확인" }));
    fireEvent.click(save);
    await screen.findByText("veilkit-page-1.jpg 저장 완료");
    expect(exportPayloadImage).toHaveBeenCalledWith("pdf-id", { page: 0, digest: "a".repeat(64), bounds: [] });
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
