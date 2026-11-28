"""Convert Python code point offsets to the UTF-16 offsets JavaScript strings use."""

import re
from bisect import bisect_left
from collections.abc import Callable

_ASTRAL = re.compile("[\U00010000-\U0010ffff]")


def utf16_offsets(text: str) -> Callable[[int], int]:
    if text.isascii() or max(text) < "\U00010000":
        return lambda index: index
    astral = [match.start() for match in _ASTRAL.finditer(text)]
    return lambda index: index + bisect_left(astral, index)
