import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { describeError } from "@/lib/errors";
import { isWellFormed } from "@/lib/rpc";

const MAX_TERMS = 100;
const MAX_TERM_CHARS = 128;

function parseTerms(draft: string): string[] | null {
  const terms = new Set<string>();
  for (const line of draft.split(/\r\n|\r|\n/)) {
    // Use the same whitespace as Python's str.strip() in the RPC validator.
    const term = line.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, "");
    if (!term) continue;
    if (term.length > MAX_TERM_CHARS * 2 || !isWellFormed(term) || [...term].length > MAX_TERM_CHARS) return null;
    terms.add(term);
    if (terms.size > MAX_TERMS) return null;
  }
  return [...terms];
}

type DictionaryEditorProps = {
  available: boolean | null;
  terms: readonly string[];
  onApply: (terms: string[]) => void;
};

export function DictionaryEditor({ available, terms, onApply }: DictionaryEditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);

  function open() {
    setDraft(terms.join("\n"));
    setInvalid(false);
    dialog.current?.showModal();
    editor.current?.focus();
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!available) return;
    const next = parseTerms(draft);
    if (!next) {
      setInvalid(true);
      editor.current?.focus();
      return;
    }
    onApply(next);
    dialog.current?.close();
  }

  const unavailable = available === false;
  return (
    <>
      <Button
        variant="ghost"
        size="compact"
        aria-haspopup="dialog"
        disabled={!available}
        title={unavailable ? describeError({ code: "DICTIONARY_UNAVAILABLE", message: "" }) : undefined}
        onClick={open}
      >
        <span aria-live="polite">
          {unavailable ? "세션 사전 사용 불가" : terms.length ? `세션 사전 (${terms.length})` : "세션 사전"}
        </span>
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="session-dictionary-title"
        onClose={() => {
          if (dialog.current?.open) return;
          setDraft("");
          setInvalid(false);
        }}
        className="m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-lg border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-scrim"
      >
        <form onSubmit={apply} className="flex flex-col gap-4 p-5">
          <h3 id="session-dictionary-title" className="text-heading font-semibold">세션 사전</h3>
          <div className="flex flex-col gap-2">
            <label htmlFor="session-dictionary-terms" className="font-medium">가릴 단어 목록</label>
            <p id="session-dictionary-help" className="text-meta text-muted-foreground">
              한 줄에 하나씩 입력하세요. 한 줄은 최대 128자, 서로 다른 단어는 최대 100개입니다. 이 앱을 종료하면 목록을 비웁니다.
            </p>
            <textarea
              ref={editor}
              id="session-dictionary-terms"
              aria-describedby={invalid ? "session-dictionary-help session-dictionary-error" : "session-dictionary-help"}
              aria-invalid={invalid}
              rows={6}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setInvalid(false);
              }}
              disabled={!available}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-body outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            {invalid && (
              <div id="session-dictionary-error" role="alert">
                <Notice tone="danger">{describeError({ code: "INVALID_DICTIONARY", message: "" })}</Notice>
              </div>
            )}
            {unavailable && <Notice tone="warning">{describeError({ code: "DICTIONARY_UNAVAILABLE", message: "" })}</Notice>}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => dialog.current?.close()}>취소</Button>
            <Button type="submit" disabled={!available}>사전 적용</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
