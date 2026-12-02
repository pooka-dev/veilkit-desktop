"""JSON-RPC methods backed by the veilkit public API."""

import base64
import binascii
import importlib.metadata
import importlib.util
import json
import platform
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any

from veilkit import (
    DetectionPolicy,
    DictionaryMatcher,
    KeysetAuthenticationError,
    KeysetNotFoundError,
    PiiMatch,
    SQLiteKeysetStore,
    detect_pii,
    pseudonymize,
    restore,
    restore_with_spans,
)

from . import files, media, payload
from .errors import RpcError
from .offsets import utf16_offsets
from .tokens import TOKEN, find_malformed, shield, unshield

MAX_TEXT_CHARS = 8 * 1024 * 1024
# Match the Rust shell's MAX_REQUEST_BYTES and reserve the envelope with its longest u64 ID.
MAX_RESTORE_JSON_TEXT_BYTES = 30 * 1024 * 1024 - len(
    b'{"jsonrpc":"2.0","id":18446744073709551615,"method":"restore_text","params":{"text":""}}'
)
MAX_DICTIONARY_TERMS = 100
MAX_DICTIONARY_TERM_CHARS = 128
_INVALID_TERM_CHARS = re.compile(r"[\r\n\ud800-\udfff]")
_TOKEN_FIXED_CHARS = len(f"[[veilkit:{'0' * 32}:]]")
Params = dict[str, Any]


def _fields(params: Params, *names: str) -> list[Any]:
    if set(params) != set(names):
        raise RpcError("INVALID_PARAMS")
    return [params[name] for name in names]


def _text(params: Params) -> str:
    (text,) = _fields(params, "text")
    if not isinstance(text, str):
        raise RpcError("INVALID_PARAMS")
    if len(text) > MAX_TEXT_CHARS:
        raise RpcError("INPUT_TOO_LARGE")
    return text


def _finance_enabled(params: Params) -> bool:
    enabled = params.pop("korean_finance", False)
    if type(enabled) is not bool:
        raise RpcError("INVALID_PARAMS")
    return enabled


def _detection_input(params: Params) -> tuple[str, list[str], DetectionPolicy | None]:
    params = params.copy()
    finance_enabled = _finance_enabled(params)
    text, terms = _dictionary_input(params)
    return text, terms, DetectionPolicy(korean_finance=True) if finance_enabled else None


def _installed(module: str) -> bool:
    return importlib.util.find_spec(module) is not None


def _dictionary_input(params: Params) -> tuple[str, list[str]]:
    params = params.copy()
    raw = params.pop("dictionary", [])
    text = _text(params)
    if not isinstance(raw, list):
        raise RpcError("INVALID_DICTIONARY")
    terms: dict[str, None] = {}
    for term in raw:
        if not isinstance(term, str) or _INVALID_TERM_CHARS.search(term):
            raise RpcError("INVALID_DICTIONARY")
        term = term.strip()
        if len(term) > MAX_DICTIONARY_TERM_CHARS:
            raise RpcError("INVALID_DICTIONARY")
        if term:
            terms[term] = None
            if len(terms) > MAX_DICTIONARY_TERMS:
                raise RpcError("INVALID_DICTIONARY")
    return text, list(terms)


def _dictionary_matcher(terms: list[str]) -> DictionaryMatcher | None:
    if not terms:
        return None
    try:
        return DictionaryMatcher(terms)
    except ImportError:
        raise RpcError("DICTIONARY_UNAVAILABLE") from None


def _dictionary_available() -> bool:
    try:
        DictionaryMatcher(())
    except ImportError:
        return False
    return True


def _shielded(text: str, terms: list[str]) -> tuple[str, list[str], str]:
    try:
        return shield(text, excluded="".join(terms))
    except ValueError:
        raise RpcError("INVALID_PARAMS") from None


def _json_text_size(text: str) -> int:
    return len(json.dumps(text, ensure_ascii=False).encode("utf-8")) - 2


def _check_mask_size(text: str, matches: list[PiiMatch]) -> None:
    # veilkit assigns ordinals to distinct originals in encounter order and reuses them for duplicates.
    token_widths: dict[str, int] = {}
    output_chars = len(text)
    for match in matches:
        original = text[match.start : match.end]
        width = token_widths.setdefault(original, _TOKEN_FIXED_CHARS + len(str(len(token_widths) + 1)))
        output_chars += width - len(original)
    if output_chars > MAX_TEXT_CHARS:
        raise RpcError("MASK_OUTPUT_TOO_LARGE")

    # JSON might take up to six bytes for a code point (e.g. an escaped NUL).
    if output_chars * 6 <= MAX_RESTORE_JSON_TEXT_BYTES:
        return
    output_bytes = 0
    cursor = 0
    for match in matches:
        output_bytes += _json_text_size(text[cursor : match.start])
        output_bytes += token_widths[text[match.start : match.end]]
        cursor = match.end
    output_bytes += _json_text_size(text[cursor:])
    if output_bytes > MAX_RESTORE_JSON_TEXT_BYTES:
        raise RpcError("MASK_OUTPUT_TOO_LARGE")


def _lookup(
    store: SQLiteKeysetStore, keyset_id: str, ordinals: list[str], originals: dict[tuple[str, str], str]
) -> str:
    """Read the originals of the requested ordinals through restore_with_spans on a probe of tokens."""
    tokens = [f"[[veilkit:{keyset_id}:{ordinal}]]" for ordinal in ordinals]
    try:
        result = restore_with_spans("".join(tokens), keyset_id, store)
    except KeysetNotFoundError:
        return "missing"
    except KeysetAuthenticationError:
        return "unreadable"
    spans = iter(result.spans)
    span = next(spans, None)
    position = shift = 0
    for ordinal, token in zip(ordinals, tokens, strict=True):
        if span is not None and span.start == position + shift:
            originals[(keyset_id, ordinal)] = span.original
            shift += (span.end - span.start) - len(token)
            span = next(spans, None)
        position += len(token)
    if span is not None:
        raise RpcError("INTERNAL")
    return "found"


class Session:
    def __init__(self) -> None:
        self._store: SQLiteKeysetStore | None = None
        self._draft: payload.Draft | None = None

    def dispatch(self, method: str, params: Params) -> Any:
        handler = _METHODS.get(method)
        if handler is None:
            raise RpcError("METHOD_NOT_FOUND")
        return handler(self, params)

    def _require_store(self) -> SQLiteKeysetStore:
        if self._store is None:
            raise RpcError("NOT_INITIALIZED")
        return self._store

    def init(self, params: Params) -> dict[str, Any]:
        key_text, store_text = _fields(params, "key", "store")
        if self._store is not None:
            raise RpcError("ALREADY_INITIALIZED")
        if not isinstance(key_text, str) or not isinstance(store_text, str):
            raise RpcError("INVALID_PARAMS")
        try:
            key = base64.b64decode(key_text, validate=True)
        except (binascii.Error, ValueError):
            raise RpcError("INVALID_PARAMS") from None
        path = Path(store_text)
        if len(key) != 32 or not path.is_absolute():
            raise RpcError("INVALID_PARAMS")
        try:
            created = not path.exists() or path.stat().st_size == 0
            self._store = SQLiteKeysetStore(path, key=key)
        except KeysetAuthenticationError:
            raise RpcError("KEYSET_AUTH_FAILED") from None
        except (ImportError, OSError, ValueError, sqlite3.Error):
            raise RpcError("STORE_UNAVAILABLE") from None
        return {"store": str(path), "created": created, "encryption": "AES-256-GCM"}

    def capabilities(self, params: Params) -> dict[str, Any]:
        _fields(params)
        return {
            "veilkit": importlib.metadata.version("veilkit"),
            "python": platform.python_version(),
            "store_open": self._store is not None,
            "limits": {"text_chars": MAX_TEXT_CHARS, "file_bytes": files.MAX_FILE_BYTES},
            "formats": {
                "text": True,
                **files.file_capabilities(),
            },
            "features": {
                "encryption": _installed("cryptography"),
                "dictionary": _dictionary_available(),
                "file_payload_only": sys.platform == "win32",
                "korean_polish": _installed("kiwipiepy"),
                "rocksdb": _installed("rocksdict"),
            },
        }

    def preview_media(self, params: Params) -> dict[str, Any]:
        if set(params) == {"media", "page", "layout"}:
            source, page, layout = _fields(params, "media", "page", "layout")
            if type(layout) is not bool:
                raise RpcError("INVALID_PARAMS")
            preview = payload.preview_layout if layout else media.preview
            return files._run_adapter(preview, *files.media_input(source), page)
        source, page, identity = _fields(params, "input", "page", "identity")
        return files.preview_media(source, page, identity)

    def prepare_payload(self, params: Params) -> dict[str, Any]:
        params = params.copy()
        korean_finance = _finance_enabled(params)
        visible_only = params.pop("visible_only", False)
        if type(visible_only) is not bool:
            raise RpcError("INVALID_PARAMS")
        source, terms = _fields(params, "media", "dictionary")
        _, terms = _dictionary_input({"text": "", "dictionary": terms})
        self._draft = None
        draft, result = files._run_adapter(
            payload.prepare,
            *files.media_input(source),
            _dictionary_matcher(terms),
            visible_only=visible_only,
            korean_finance=korean_finance,
        )
        self._draft = draft
        return result

    def restore_payload(self, params: Params) -> dict[str, Any]:
        draft_id, text = _fields(params, "id", "text")
        if self._draft is None or self._draft.id != draft_id:
            raise RpcError("PAYLOAD_EXPIRED")
        if not isinstance(text, str):
            raise RpcError("INVALID_PARAMS")
        if len(text) > payload.TEXT_LIMIT:
            raise RpcError("INPUT_TOO_LARGE")
        return self._draft.restore(text)

    def export_payload_image(self, params: Params) -> str:
        source, page, digest, bounds = _fields(params, "media", "page", "digest", "bounds")
        jpeg = files._run_adapter(payload.jpeg, *files.media_input(source), page, digest, bounds)
        return base64.b64encode(jpeg).decode("ascii")

    def mask_file(self, params: Params) -> dict[str, Any]:
        file_params = params.copy()
        identity = file_params.pop("identity", None)
        source, target, options = _fields(file_params, "input", "output", "options")
        return files.mask_file(self._require_store(), source, target, options, identity)

    def restore_file(self, params: Params) -> dict[str, str]:
        file_params = params.copy()
        identity = file_params.pop("identity", None)
        expected_sha256 = file_params.pop("expected_sha256", None)
        source, target, options, keyset_id = _fields(file_params, "input", "output", "options", "keyset_id")
        return files.restore_file(self._require_store(), source, target, options, keyset_id, identity, expected_sha256)

    def detect(self, params: Params) -> dict[str, Any]:
        text, terms, policy = _detection_input(params)
        dictionary = _dictionary_matcher(terms)
        shielded, _, _ = _shielded(text, terms)
        to16 = utf16_offsets(text)
        return {
            "matches": [
                {"start": to16(match.start), "end": to16(match.end), "kind": match.kind}
                for match in detect_pii(shielded, dictionary=dictionary, policy=policy)
            ]
        }

    def mask_text(self, params: Params) -> dict[str, Any]:
        text, terms, policy = _detection_input(params)
        store = self._require_store()
        dictionary = _dictionary_matcher(terms)
        shielded, existing, marker = _shielded(text, terms)
        matches = detect_pii(shielded, dictionary=dictionary, policy=policy)
        if not matches:
            return {"text": text, "keyset_id": None, "spans": [], "verified": None}
        _check_mask_size(text, matches)
        masked = pseudonymize(shielded, store, dictionary=dictionary, policy=policy)
        try:
            output = unshield(masked.text, existing, marker)
        except ValueError:
            raise RpcError("INTERNAL") from None
        # Restoring only this keyset must give the input back; tokens that were already there stay as they are.
        verified = restore(output, masked.keyset_id, store) == text
        tokens = [token for token in TOKEN.finditer(output) if token[1] == masked.keyset_id]
        # pseudonymize() replaces the same detect_pii() spans in order, so kinds line up with tokens.
        kinds = [match.kind for match in matches] if len(tokens) == len(matches) else [None] * len(tokens)
        to16 = utf16_offsets(output)
        return {
            "text": output,
            "keyset_id": masked.keyset_id,
            "verified": verified,
            "spans": [
                {"start": to16(token.start()), "end": to16(token.end()), "ordinal": int(token[2]), "kind": kind}
                for token, kind in zip(tokens, kinds, strict=True)
            ],
        }

    def restore_text(self, params: Params) -> dict[str, Any]:
        """Restore every keyset in one pass, like veilkit's restore() does for one keyset."""
        text = _text(params)
        store = self._require_store()
        found = list(TOKEN.finditer(text))
        wanted: dict[str, dict[str, None]] = {}
        for token in found:
            wanted.setdefault(token[1], {})[token[2]] = None
        originals: dict[tuple[str, str], str] = {}
        status = {
            keyset_id: _lookup(store, keyset_id, list(ordinals), originals) for keyset_id, ordinals in wanted.items()
        }

        parts: list[str] = []
        restored: list[tuple[int, int, str, int]] = []
        unresolved: list[tuple[int, int, str, int, str]] = []
        cursor = position = 0
        for token in found:
            before = text[cursor : token.start()]
            parts.append(before)
            position += len(before)
            keyset_id, ordinal = token[1], token[2]
            original = originals.get((keyset_id, ordinal))
            if original is None:
                reason = "ordinal_missing" if status[keyset_id] == "found" else f"keyset_{status[keyset_id]}"
                unresolved.append((position, position + len(token[0]), keyset_id, int(ordinal), reason))
                replacement = token[0]
            else:
                restored.append((position, position + len(original), keyset_id, int(ordinal)))
                replacement = original
            parts.append(replacement)
            position += len(replacement)
            cursor = token.end()
        parts.append(text[cursor:])
        output = "".join(parts)

        flagged = sorted([(start, end) for start, end, *_ in (*restored, *unresolved)])
        to16 = utf16_offsets(output)
        return {
            "text": output,
            "keysets": [{"id": keyset_id, "status": state} for keyset_id, state in status.items()],
            "restored": [
                {"start": to16(start), "end": to16(end), "keyset_id": keyset_id, "ordinal": ordinal}
                for start, end, keyset_id, ordinal in restored
            ],
            "unresolved": [
                {"start": to16(start), "end": to16(end), "keyset_id": keyset_id, "ordinal": ordinal, "reason": reason}
                for start, end, keyset_id, ordinal, reason in unresolved
            ],
            "malformed": [{"start": to16(start), "end": to16(end)} for start, end in find_malformed(output, flagged)],
        }


_METHODS = {
    "init": Session.init,
    "capabilities": Session.capabilities,
    "detect": Session.detect,
    "mask_text": Session.mask_text,
    "restore_text": Session.restore_text,
    "preview_media": Session.preview_media,
    "prepare_payload": Session.prepare_payload,
    "restore_payload": Session.restore_payload,
    "export_payload_image": Session.export_payload_image,
    "mask_file": Session.mask_file,
    "restore_file": Session.restore_file,
}
