// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app";
import sample from "@/samples/sample-ko.txt?raw";
import { SidecarBridge } from "@/test/sidecar-bridge";

const harness = vi.hoisted(() => ({
  bridge: null as null | { rpc: (method: string, params: unknown) => Promise<unknown> },
  failWith: null as string | null,
  failOnce: null as null | { method: string; code: string },
  copied: [] as string[],
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, args?: { method: string; params: unknown }) => {
    if (command === "app_status") {
      return { state: "ready", error: null, store_path: "/tmp/keysets.sqlite3", key_source: "ephemeral" };
    }
    if (harness.failWith) throw { code: harness.failWith, message: "" };
    if (harness.failOnce?.method === args?.method) {
      const { code } = harness.failOnce!;
      harness.failOnce = null;
      throw { code, message: "" };
    }
    return harness.bridge!.rpc(args!.method, args!.params);
  },
}));

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: async (text: string) => void harness.copied.push(text),
}));

let bridge: SidecarBridge;

beforeAll(async () => {
  // jsdom has the dialog element but does not implement the browser's modal lifecycle.
  if (!HTMLDialogElement.prototype.showModal) {
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: {
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        value(this: HTMLDialogElement) {
          this.open = false;
          this.dispatchEvent(new Event("close"));
        },
      },
    });
  }
  bridge = await SidecarBridge.start();
});
afterAll(() => bridge.stop());
beforeEach(() => {
  harness.bridge = bridge;
  harness.failWith = null;
  harness.failOnce = null;
  harness.copied = [];
});
afterEach(cleanup);

async function renderReady() {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText(/준비됨/);
  return user;
}

const maskInput = () => screen.getByRole("textbox", { name: "가릴 텍스트" });
const maskButton = () => screen.getByRole("button", { name: /^가리기/ });
const dictionaryButton = () => screen.getByRole("button", { name: /^세션 사전/ });
const dictionaryEditor = () => within(screen.getByRole("dialog", { name: "세션 사전" }));

describe("text masking", () => {
  it("highlights every kind in the sample, masks once and verifies the round trip", async () => {
    const user = await renderReady();
    const before = bridge.storeBytes();
    await user.click(screen.getByRole("button", { name: "합성 샘플" }));

    await screen.findByText("탐지 9건");
    const summary = screen.getByRole("list", { name: "종류별 탐지 건수" });
    expect(Array.from(summary.querySelectorAll("li"), (item) => item.textContent)).toEqual([
      "EMAIL이메일 2",
      "PHONE전화번호 1",
      "RRN주민등록번호 1",
      "BIZNO사업자등록번호 1",
      "CARD카드번호 1",
      "ACCOUNT계좌번호 1",
      "PASSPORT여권번호 1",
      "IPIP 주소 1",
    ]);
    expect(bridge.storeBytes()).toBe(before);

    await user.click(maskButton());
    await screen.findByText("복원하면 원문과 정확히 일치합니다");
    expect(bridge.storeBytes()).not.toBe(before);

    const output = screen.getByRole("region", { name: "가린 텍스트" });
    const labels = Array.from(output.querySelectorAll(".kind-chip"), (chip) => chip.getAttribute("data-label"));
    expect(labels).toEqual(["PHONE 1", "EMAIL 2", "RRN 3", "BIZNO 4", "CARD 5", "ACCOUNT 6", "PASSPORT 7", "IP 8", "EMAIL 2"]);

    await user.click(screen.getByRole("button", { name: "출력 복사" }));
    expect(harness.copied).toHaveLength(1);
    expect(harness.copied[0]).toMatch(/^\[합성 예시/);
    expect(harness.copied[0]).toMatch(/\[\[veilkit:[0-9a-f]{32}:1\]\]/);
    expect(harness.copied[0]).not.toContain("user@example.org");
    expect(harness.copied[0]!.length).toBeGreaterThan(sample.length);
  });

  it("disables masking when nothing is detected and marks stale output", async () => {
    const user = await renderReady();
    await user.click(maskInput());
    await user.paste("가릴 값이 없는 문장");
    await screen.findByText("가릴 값이 없습니다");
    expect(maskButton()).toBeDisabled();

    await user.paste(" user@example.org");
    await screen.findByText("탐지 1건");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    await screen.findByText("복원하면 원문과 정확히 일치합니다");

    await user.paste("!");
    expect(await screen.findByRole("button", { name: "입력이 바뀌었습니다 · 다시 가리기" })).toBeInTheDocument();
  });

  it("places highlights by UTF-16 offsets after emoji and shows raw tokens on request", async () => {
    const user = await renderReady();
    await user.click(maskInput());
    await user.paste("🙂🙂 메일 user@example.org");
    await screen.findByText("탐지 1건");
    const marks = document.querySelectorAll(".kind-mark");
    expect(Array.from(marks, (mark) => mark.textContent)).toEqual(["user@example.org"]);

    await user.click(maskButton());
    await screen.findByText("복원하면 원문과 정확히 일치합니다");
    await user.click(screen.getByRole("radio", { name: "원문 토큰" }));
    const output = screen.getByRole("region", { name: "가린 텍스트" });
    expect(output.querySelector(".raw-token-view")?.textContent).toMatch(/^\[\[veilkit:[0-9a-f]{32}:1\]\]$/);
  });

  it("keeps stored tokens intact and verified when masking text that already holds them", async () => {
    const user = await renderReady();
    await user.click(maskInput());
    await user.paste("메일 user@example.org");
    await screen.findByText("탐지 1건");
    await user.click(maskButton());
    await screen.findByText("복원하면 원문과 정확히 일치합니다");
    await user.click(screen.getByRole("button", { name: "출력 복사" }));
    const first = harness.copied[0]!;

    await user.clear(maskInput());
    await user.click(maskInput());
    await user.paste(`${first} 전화 010-0000-0000`);
    await screen.findByText("탐지 1건");
    await user.click(maskButton());
    await waitFor(() => {
      const chips = screen.getByRole("region", { name: "가린 텍스트" }).querySelectorAll(".kind-chip");
      expect(Array.from(chips, (chip) => chip.getAttribute("data-label"))).toEqual(["PHONE 1"]);
    });
    expect(screen.getByText("복원하면 원문과 정확히 일치합니다")).toBeInTheDocument();
    expect(screen.queryByText("복원 결과가 원문과 다릅니다")).toBeNull();
    await user.click(screen.getByRole("button", { name: /출력 복사|복사됨/ }));
    expect(harness.copied.at(-1)!.startsWith(`${first} 전화 [[veilkit:`)).toBe(true);
  });

  it("refuses text with unpaired surrogates without calling the sidecar", async () => {
    await renderReady();
    fireEvent.change(maskInput(), { target: { value: "\uD800 user@example.org" } });
    expect(await screen.findByText(/짝이 맞지 않는 문자/)).toBeInTheDocument();
    expect(screen.getByText("탐지하지 못했습니다")).toBeInTheDocument();
  });

  it("asks the user to split text when its masked output would exceed the restore limit", async () => {
    const user = await renderReady();
    const text = "user@example.org";
    const input = maskInput() as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: text } });
    await screen.findByText("탐지 1건");
    harness.failOnce = { method: "mask_text", code: "MASK_OUTPUT_TOO_LARGE" };
    await user.click(maskButton());
    await screen.findByText("가린 결과가 복원 한도를 넘습니다. 텍스트를 나눠 가리세요.");
    expect(input.value).toBe(text);
    expect(screen.getByRole("button", { name: "출력 복사" })).toBeDisabled();
  });
});

describe("session dictionary", () => {
  it("applies literals on demand, restores exactly and forgets the list after restarting", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await screen.findByText(/준비됨/);
    const term = "Project-Sapphire";
    const text = `🙂 ${term} / user@example.org / project-sapphire`;
    const before = bridge.storeBytes();

    const input = maskInput() as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: text } });
    await screen.findByText("탐지 1건");
    await user.click(dictionaryButton());
    const words = dictionaryEditor().getByRole<HTMLTextAreaElement>("textbox", { name: "가릴 단어 목록" });
    expect(document.activeElement).toBe(words);
    fireEvent.change(words, { target: { value: `  ${term}  \n\n${term}\n` } });

    expect(screen.getByText("탐지 1건")).toBeInTheDocument();
    expect(input.value).toBe(text);
    expect(bridge.storeBytes()).toBe(before);
    await user.click(dictionaryEditor().getByRole("button", { name: "사전 적용" }));
    await screen.findByText("탐지 2건");
    const summary = screen.getByRole("list", { name: "종류별 탐지 건수" });
    expect(within(summary).getByText("DICTIONARY")).toBeInTheDocument();
    expect(within(summary).getByText("EMAIL")).toBeInTheDocument();
    expect(dictionaryButton().textContent).toBe("세션 사전 (1)");
    expect((maskInput() as HTMLTextAreaElement).value).toBe(text);
    expect(Array.from(document.querySelectorAll(".kind-mark"), (item) => item.textContent)).toEqual([term, "user@example.org"]);
    expect(bridge.storeBytes()).toBe(before);

    await user.click(maskButton());
    await screen.findByText("복원하면 원문과 정확히 일치합니다");
    const output = screen.getByRole("region", { name: "가린 텍스트" });
    expect(Array.from(output.querySelectorAll(".kind-chip"), (item) => item.getAttribute("data-label"))).toEqual([
      "DICTIONARY 1", "EMAIL 2",
    ]);
    await user.click(screen.getByRole("button", { name: "출력 복사" }));
    const masked = harness.copied[0]!;
    expect(masked).not.toContain(term);
    await user.click(screen.getByRole("button", { name: /복원으로 보내기/ }));
    expect((await screen.findByRole("region", { name: "복원한 텍스트" })).textContent).toBe(text);
    await user.click(screen.getByRole("radio", { name: "가리기" }));
    expect(dictionaryButton().textContent).toBe("세션 사전 (1)");

    unmount();
    await bridge.restart();
    await renderReady();
    await user.click(dictionaryButton());
    expect(dictionaryEditor().getByRole<HTMLTextAreaElement>("textbox").value).toBe("");
    await user.click(dictionaryEditor().getByRole("button", { name: "취소" }));
    fireEvent.change(maskInput(), { target: { value: text } });
    await screen.findByText("탐지 1건");
    expect(screen.queryByText("DICTIONARY")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "복원" }));
    fireEvent.change(screen.getByRole("textbox", { name: "복원할 텍스트" }), { target: { value: masked } });
    expect((await screen.findByRole("region", { name: "복원한 텍스트" })).textContent).toBe(text);
  });

  it("keeps the applied list on invalid edits and hides output when the dictionary changes", async () => {
    const user = await renderReady();
    fireEvent.change(maskInput(), { target: { value: "Project-Sapphire / user@example.org" } });
    await screen.findByText("탐지 1건");
    await user.click(dictionaryButton());
    fireEvent.change(dictionaryEditor().getByRole("textbox"), { target: { value: "Project-Sapphire" } });
    await user.click(dictionaryEditor().getByRole("button", { name: "사전 적용" }));
    await screen.findByText("탐지 2건");
    await user.click(maskButton());
    await screen.findByText("복원하면 원문과 정확히 일치합니다");
    const before = bridge.storeBytes();

    await user.click(dictionaryButton());
    const editor = dictionaryEditor();
    const words = editor.getByRole<HTMLTextAreaElement>("textbox");
    const tooLong = "가".repeat(129);
    const tooMany = Array.from({ length: 101 }, (_, index) => `term-${index}`).join("\n");
    for (const invalid of [tooLong, tooMany]) {
      fireEvent.change(words, { target: { value: invalid } });
      await user.click(editor.getByRole("button", { name: "사전 적용" }));
      expect(editor.getByRole("alert").textContent).toMatch(/^사전 목록을 확인하세요/);
      expect(words.value).toBe(invalid);
      expect(words.getAttribute("aria-invalid")).toBe("true");
    }
    await user.click(editor.getByRole("button", { name: "취소" }));
    expect(dictionaryButton().textContent).toBe("세션 사전 (1)");
    expect(screen.getByText("탐지 2건")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "가린 텍스트" })).toBeInTheDocument();

    await user.click(dictionaryButton());
    const reopened = dictionaryEditor().getByRole<HTMLTextAreaElement>("textbox");
    expect(reopened.value).toBe("Project-Sapphire");
    fireEvent.change(reopened, { target: { value: "" } });
    await user.click(dictionaryEditor().getByRole("button", { name: "사전 적용" }));
    await screen.findByText("탐지 1건");
    expect(screen.queryByRole("region", { name: "가린 텍스트" })).toBeNull();
    expect(screen.getByRole("button", { name: "사전이 바뀌었습니다 · 다시 가리기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "출력 복사" })).toBeDisabled();
    expect(bridge.storeBytes()).toBe(before);
  });

  it("disables editing when the real sidecar lacks the dictionary dependency", async () => {
    const withoutDictionary = await SidecarBridge.start({ withoutDictionary: true });
    harness.bridge = withoutDictionary;
    try {
      const user = await renderReady();
      expect(screen.getByRole("button", { name: "세션 사전 사용 불가" })).toBeDisabled();
      fireEvent.change(maskInput(), { target: { value: "Project-Sapphire / user@example.org" } });
      await screen.findByText("탐지 1건");
      await user.click(maskButton());
      await screen.findByText("복원하면 원문과 정확히 일치합니다");
    } finally {
      await withoutDictionary.stop();
    }
  });

  it.each(["detect", "retry detection", "mask_text"] as const)(
    "updates dictionary availability on dependency loss and recovery through %s",
    async (method) => {
      const switched = await SidecarBridge.start();
      harness.bridge = switched;
      try {
        const user = await renderReady();
        const text = "Project-Sapphire / user@example.org";
        const before = switched.storeBytes();
        await user.click(dictionaryButton());
        fireEvent.change(dictionaryEditor().getByRole("textbox"), { target: { value: "Project-Sapphire" } });
        await user.click(dictionaryEditor().getByRole("button", { name: "사전 적용" }));
        fireEvent.change(maskInput(), { target: { value: text } });
        await screen.findByText("탐지 2건");
        await switched.restart({ withoutDictionary: true });

        if (method === "mask_text") await user.click(maskButton());
        else fireEvent.change(maskInput(), { target: { value: `${text}.` } });
        expect(await screen.findByRole("button", { name: "세션 사전 사용 불가" })).toBeDisabled();
        await screen.findByText("적용한 사전을 사용할 수 없어 일반 규칙만 적용합니다.");
        await screen.findByText("탐지 1건");
        expect(switched.storeBytes()).toBe(before);
        expect(screen.queryByRole("region", { name: "가린 텍스트" })).toBeNull();

        await user.click(maskButton());
        await screen.findByText("복원하면 원문과 정확히 일치합니다");
        const output = screen.getByRole("region", { name: "가린 텍스트" });
        expect(output.textContent).toContain("Project-Sapphire");
        expect(output.textContent).not.toContain("user@example.org");

        await switched.restart({ withoutDictionary: false });
        if (method === "detect") {
          fireEvent.change(maskInput(), { target: { value: text } });
          await screen.findByText("탐지 2건");
        } else if (method === "retry detection") {
          await user.click(screen.getByRole("button", { name: "다시 탐지" }));
          await screen.findByText("탐지 2건");
        }
        await user.click(maskButton());
        await screen.findByRole("button", { name: "세션 사전 (1)" });
        await waitFor(() => {
          const recovered = screen.getByRole("region", { name: "가린 텍스트" });
          const labels = Array.from(recovered.querySelectorAll(".kind-chip"), (chip) => chip.getAttribute("data-label"));
          expect(labels).toEqual(["DICTIONARY 1", "EMAIL 2"]);
          expect(recovered.textContent).not.toContain("Project-Sapphire");
        });
        expect(screen.queryByText("적용한 사전을 사용할 수 없어 일반 규칙만 적용합니다.")).toBeNull();
      } finally {
        await switched.stop();
      }
    },
  );
});

describe("text restoring", () => {
  it("restores sent output and reports unknown, missing and broken tokens", async () => {
    const user = await renderReady();
    await user.click(maskInput());
    await user.paste("담당 010-0000-0000 / user@example.org");
    await screen.findByText("탐지 2건");
    await user.click(maskButton());
    await screen.findByText("복원하면 원문과 정확히 일치합니다");
    await user.click(screen.getByRole("button", { name: /복원으로 보내기/ }));

    expect(screen.getByRole("radio", { name: "복원" })).toBeChecked();
    const input = screen.getByRole("textbox", { name: "복원할 텍스트" });
    await waitFor(() => expect(document.activeElement).toBe(input));
    const result = await screen.findByRole("region", { name: "복원한 텍스트" });
    await waitFor(() => expect(result.textContent).toBe("담당 010-0000-0000 / user@example.org"));
    expect(screen.getByRole("button", { name: "결과 복사" })).not.toBeDisabled();
    expect(screen.getByText(/저장소에 있음/)).toBeInTheDocument();
    const restored = Array.from(result.querySelectorAll(".kind-text"), (span) => span.getAttribute("title"));
    expect(restored[0]).toMatch(/^전화번호 · 키셋/);

    const keysetId = /\[\[veilkit:([0-9a-f]{32}):1\]\]/.exec((input as HTMLTextAreaElement).value)![1]!;
    await user.click(input);
    await user.paste(` [[veilkit:${keysetId}:9]] [[veilkit:${"0".repeat(32)}:1]] [veilkit:${keysetId}:1]]`);
    expect(screen.getByRole("button", { name: "결과 복사" })).toBeDisabled();

    await screen.findByText("키셋에 없는 번호의 토큰 1개는 그대로 두었습니다");
    expect(screen.getByText("찾지 못한 키셋의 토큰 1개는 그대로 두었습니다")).toBeInTheDocument();
    expect(screen.getByText("형식이 깨진 토큰 1개는 복원하지 않았습니다")).toBeInTheDocument();
    expect(screen.getByText(/저장소에 없음/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "결과 복사" })).not.toBeDisabled();
  });
});

describe("sidecar failures", () => {
  it("clears a detection error once a retry succeeds", async () => {
    const user = await renderReady();
    harness.failOnce = { method: "detect", code: "SIDECAR_EXITED" };
    await user.click(maskInput());
    await user.paste("user@example.org");
    await screen.findByText("탐지하지 못했습니다");
    await user.click(screen.getByRole("button", { name: "다시 탐지" }));
    await screen.findByText("탐지 1건");
    expect(screen.queryByRole("button", { name: "다시 탐지" })).toBeNull();
    expect(screen.queryByText(/응답 전에 종료됐습니다/)).toBeNull();
  });

  it("clears a restore error once a retry succeeds", async () => {
    const user = await renderReady();
    await user.click(screen.getByRole("radio", { name: "복원" }));
    harness.failOnce = { method: "restore_text", code: "SIDECAR_TIMEOUT" };
    await user.click(screen.getByRole("textbox", { name: "복원할 텍스트" }));
    await user.paste("토큰 없는 문장");
    await screen.findByText(/제시간에 응답하지 않았습니다/);
    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    await screen.findByText("토큰을 찾지 못해 입력을 그대로 보여 줍니다");
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(screen.queryByText(/제시간에 응답하지 않았습니다/)).toBeNull();
  });

  it("shows the cause and a retry on the store screen", async () => {
    harness.failWith = "KEY_MISSING";
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "veilkit 연결 안 됨" }));
    const heading = screen.getByRole("heading", { name: "키셋 저장소와 엔진" });
    const page = heading.closest("div")!;
    expect(within(page).getByText(/키체인에 키가 없습니다/)).toBeInTheDocument();

    harness.failWith = null;
    await user.click(screen.getByRole("button", { name: "다시 연결" }));
    expect(await screen.findByText(/준비됨/)).toBeInTheDocument();
  });
});
