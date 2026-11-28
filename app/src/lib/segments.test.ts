import { describe, expect, it } from "vitest";
import { segment } from "./segments";
import { findTokens, shortId } from "./tokens";
import { countKinds } from "./kinds";

describe("segment", () => {
  it("splits plain and marked runs in order", () => {
    const parts = segment("a bb c", [{ start: 2, end: 4 }]);
    expect(parts.map((part) => [part.text, Boolean(part.mark)])).toEqual([
      ["a ", false],
      ["bb", true],
      [" c", false],
    ]);
  });

  it("uses UTF-16 offsets after emoji", () => {
    const text = "🙂 user@example.org";
    const [, marked] = segment(text, [{ start: 3, end: text.length }]);
    expect(marked?.text).toBe("user@example.org");
  });

  it("skips overlapping, empty and out-of-range marks", () => {
    const parts = segment("abcdef", [
      { start: 0, end: 3 },
      { start: 2, end: 4 },
      { start: 4, end: 4 },
      { start: 5, end: 9 },
    ]);
    expect(parts.map((part) => part.text)).toEqual(["abc", "def"]);
  });
});

describe("tokens", () => {
  const id = "0123456789abcdef0123456789abcdef";

  it("finds only well-formed tokens", () => {
    const text = `[[veilkit:${id}:2]] [veilkit:${id}:3]] [[veilkit:${id}:0]] [[veilkit:${id.toUpperCase()}:1]]`;
    expect(findTokens(text)).toEqual([{ start: 0, end: 46, keysetId: id, ordinal: 2 }]);
  });

  it("shortens keyset ids for display", () => {
    expect(shortId(id)).toBe("0123…cdef");
  });
});

describe("countKinds", () => {
  it("counts in display order", () => {
    expect(countKinds(["IP", "EMAIL", "EMAIL"])).toEqual([
      ["EMAIL", 2],
      ["IP", 1],
    ]);
  });
});
