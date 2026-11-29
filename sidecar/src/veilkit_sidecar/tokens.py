"""Recognize veilkit tokens in text that a person or a model may have edited."""

import re
from bisect import bisect_right

# veilkit's restorable token, `[[veilkit:<keyset_id>:<ordinal>]]`. Ordinals stay within nine digits so they
# fit JavaScript numbers; longer ones are reported as malformed instead.
TOKEN = re.compile(r"\[\[veilkit:([0-9a-f]{32}):([1-9][0-9]{0,8})\]\]")

_LOOSE = re.compile(
    r"\[{0,2}[ \t]{0,3}veilkit[ \t]{0,3}:[ \t]{0,3}[^\s\]:]{1,40}"
    r"(?:[ \t]{0,3}:[ \t]{0,3}[^\s\]]{0,8})?[ \t]{0,3}\]{0,2}",
    re.IGNORECASE,
)
MAX_MALFORMED = 500
_MARKERS = range(0xE000, 0xF900)


def find_malformed(text: str, exclude: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """Return token-like spans outside `exclude` (sorted, non-overlapping) that cannot be restored."""
    starts = [start for start, _ in exclude]
    ends = [end for _, end in exclude]
    found: list[tuple[int, int]] = []
    for match in _LOOSE.finditer(text):
        start, end = match.span()
        first_after = bisect_right(ends, start)
        if first_after < len(starts) and starts[first_after] < end:
            continue
        found.append((start, end))
        if len(found) == MAX_MALFORMED:
            break
    return found


def shield(text: str, *, excluded: str = "") -> tuple[str, list[str], str]:
    """Hide existing tokens behind same-length runs of an unused private-use character.

    Detection rules never match these characters, so digits inside an existing keyset ID are not
    masked again, and keyword distances stay the same as in the original text.
    Exclude dictionary characters as well so literal matching cannot alter a shielded token.
    """
    tokens = [match[0] for match in TOKEN.finditer(text)]
    if not tokens:
        return text, [], ""
    marker = next((chr(code) for code in _MARKERS if chr(code) not in excluded and chr(code) not in text), None)
    if marker is None:
        raise ValueError("No private-use character is free in this text")
    return TOKEN.sub(lambda match: marker * len(match[0]), text), tokens, marker


def unshield(text: str, tokens: list[str], marker: str) -> str:
    parts: list[str] = []
    cursor = 0
    for token in tokens:
        start = text.index(marker, cursor)
        end = start + len(token)
        if text[start:end] != marker * len(token):
            raise ValueError("A shielded token was altered")
        parts.extend((text[cursor:start], token))
        cursor = end
    if marker and marker in text[cursor:]:
        raise ValueError("A shielded token was altered")
    parts.append(text[cursor:])
    return "".join(parts)
