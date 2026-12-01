"""File operations for paths supplied by the trusted desktop shell."""

import base64
import binascii
import importlib
import os
import re
import stat
from collections.abc import Iterator
from contextlib import contextmanager, redirect_stderr, redirect_stdout, suppress
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from secrets import token_hex
from typing import Any
from zipfile import BadZipFile, ZipFile

from veilkit import DetectionPolicy, KeysetAuthenticationError, KeysetNotFoundError, SQLiteKeysetStore

from . import media
from .errors import RpcError

MAX_FILE_BYTES = 16 * 1024 * 1024
_MAX_ZIP_ENTRIES = 2048
_MAX_ZIP_BYTES = 64 * 1024 * 1024
_KEYSET_ID = re.compile(r"[0-9a-f]{32}")
_SHA256 = re.compile(r"[0-9a-f]{64}")
_FORMATS = {
    ".csv": "csv",
    ".md": "markdown",
    ".markdown": "markdown",
    ".docx": "docx",
    ".hwpx": "hwpx",
    ".xlsx": "xlsx",
    ".png": "image",
    ".pdf": "pdf",
}
_REQUIRES = {
    "csv": ("veilkit_native_formats",),
    "markdown": ("veilkit_native_formats",),
    "docx": ("docx",),
    "hwpx": ("lxml",),
    "xlsx": ("openpyxl", "defusedxml", "lxml"),
    "xlsx_umya": ("veilkit_native_xlsx",),
    "image": ("PIL",),
    "pdf": ("PIL", "pypdfium2"),
}
_MASK_OPTIONS = {
    "csv": {"header", "columns", "mode"},
    "xlsx": {"sheet", "rows", "columns", "header_rows", "mode", "engine", "korean_finance"},
    "image": {"source_digest", "reviewed_pages", "regions"},
    "pdf": {"source_digest", "reviewed_pages", "regions"},
}
_RESTORE_OPTIONS = {"csv": {"header"}, "xlsx": {"engine"}}
_NATIVE_ENTRYPOINTS = {"csv": "rewrite_csv", "markdown": "rewrite_markdown", "xlsx_umya": "rewrite_workbook"}


def file_capabilities() -> dict[str, bool]:
    return {name: _available(name, deps) for name, deps in _REQUIRES.items()}


def _available(name: str, deps: tuple[str, ...]) -> bool:
    entrypoint = _NATIVE_ENTRYPOINTS.get(name)
    if entrypoint is None:
        return all(importlib.util.find_spec(module) is not None for module in deps)
    try:
        return callable(getattr(importlib.import_module(deps[0]), entrypoint, None))
    except ImportError:
        return False


def _absolute_path(value: Any) -> Path:
    if not isinstance(value, str) or "\0" in value:
        raise RpcError("INVALID_PARAMS")
    path = Path(value)
    if not path.is_absolute() or ".." in path.parts:
        raise RpcError("INVALID_PARAMS")
    return path


def _paths(input_path: Any, output_path: Any) -> tuple[Path, Path, str]:
    source, target = _absolute_path(input_path), _absolute_path(output_path)
    name = _FORMATS.get(source.suffix.lower())
    if name is None or _FORMATS.get(target.suffix.lower()) != name:
        raise RpcError("FILE_FORMAT_UNSUPPORTED")
    return source, target, name


def _check_identity(fd: int, expected: Any) -> os.stat_result:
    info = os.fstat(fd)
    if expected is not None and [info.st_dev, info.st_ino] != expected:
        raise RpcError("FILE_UNAVAILABLE")
    return info


def _identities(identity: Any) -> tuple[list[int] | None, list[int] | None]:
    if identity is None:
        return None, None
    if not isinstance(identity, dict) or set(identity) != {"input", "output_parent"}:
        raise RpcError("INVALID_PARAMS")
    for value in identity.values():
        if not isinstance(value, list) or len(value) != 2 or any(type(part) is not int or part < 0 for part in value):
            raise RpcError("INVALID_PARAMS")
    return identity["input"], identity["output_parent"]


def _options(name: str, options: Any, *, restoring: bool = False) -> dict[str, Any]:
    allowed = _RESTORE_OPTIONS if restoring else _MASK_OPTIONS
    if not isinstance(options, dict) or set(options) - allowed.get(name, set()):
        raise RpcError("INVALID_PARAMS")
    result = options.copy()
    korean_finance = result.pop("korean_finance", False)
    if type(korean_finance) is not bool:
        raise RpcError("INVALID_PARAMS")
    if korean_finance and result.get("mode", "pii") == "pii":
        result["policy"] = DetectionPolicy(korean_finance=True)
    for field in {"rows", "columns"} & result.keys():
        value = result[field]
        if not isinstance(value, list) or len(value) != 2 or any(type(item) is not int for item in value):
            raise RpcError("INVALID_PARAMS")
        result[field] = tuple(value)
    return result


def _adapter(name: str, options: dict[str, Any]) -> Any:
    # openpyxl is imported by the XLSX adapter even when the optional umya engine is chosen.
    available = file_capabilities()
    if not available[name] or (options.get("engine") == "umya" and not available["xlsx_umya"]):
        raise RpcError("FILE_FORMAT_UNAVAILABLE")
    try:
        return importlib.import_module("veilkit.documents.pdf" if name == "pdf" else f"veilkit.{name}")
    except ImportError:
        raise RpcError("FILE_FORMAT_UNAVAILABLE") from None


def _read(path: Path, name: str, identity: list[int] | None = None) -> bytes:
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            info = _check_identity(stream.fileno(), identity)
            if not stat.S_ISREG(info.st_mode):
                raise RpcError("FILE_UNAVAILABLE")
            if info.st_size > MAX_FILE_BYTES:
                raise RpcError("FILE_TOO_LARGE")
            data = stream.read(MAX_FILE_BYTES + 1)
    except OSError:
        raise RpcError("FILE_UNAVAILABLE") from None
    _check_document(data, name)
    return data


def _check_document(data: bytes, name: str) -> None:
    if len(data) > MAX_FILE_BYTES:
        raise RpcError("FILE_TOO_LARGE")
    if name in {"docx", "hwpx", "xlsx"}:
        try:
            with ZipFile(BytesIO(data)) as archive:
                entries = archive.infolist()
            if len(entries) > _MAX_ZIP_ENTRIES or sum(entry.file_size for entry in entries) > _MAX_ZIP_BYTES:
                raise RpcError("FILE_TOO_LARGE")
        except (BadZipFile, ValueError):
            raise RpcError("FILE_INVALID") from None


@contextmanager
def _output_directory(target: Path, identity: list[int] | None) -> Iterator[int]:
    try:
        directory = os.open(target.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError:
        raise RpcError("FILE_UNAVAILABLE") from None
    try:
        _check_identity(directory, identity)
        try:
            os.stat(target.name, dir_fd=directory, follow_symlinks=False)
        except FileNotFoundError:
            pass
        except OSError:
            raise RpcError("FILE_UNAVAILABLE") from None
        else:
            raise RpcError("FILE_EXISTS")
        yield directory
    finally:
        os.close(directory)


def _publish(directory: int, target_name: str, data: bytes) -> None:
    temporary = None
    try:
        name = f".veilkit-{token_hex(16)}"
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=directory)
        temporary = name
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        # An atomic hard link publishes the completed file without replacing an existing path.
        os.link(temporary, target_name, src_dir_fd=directory, dst_dir_fd=directory)
    except FileExistsError:
        raise RpcError("FILE_EXISTS") from None
    except OSError:
        raise RpcError("FILE_UNAVAILABLE") from None
    finally:
        if temporary is not None:
            with suppress(OSError):
                os.unlink(temporary, dir_fd=directory)


def _run_adapter(operation: Any, *args: Any, **options: Any) -> Any:
    try:
        # Parser warnings can quote cells and metadata. Only the fixed RPC errors leave the adapter.
        with open(os.devnull, "w") as sink, redirect_stdout(sink), redirect_stderr(sink):
            return operation(*args, **options)
    except ImportError:
        raise RpcError("FILE_FORMAT_UNAVAILABLE") from None
    except KeysetNotFoundError:
        raise RpcError("FILE_KEYSET_MISSING") from None
    except KeysetAuthenticationError:
        raise RpcError("KEYSET_AUTH_FAILED") from None
    except (BadZipFile, ValueError, TypeError):
        raise RpcError("FILE_INVALID") from None


def mask_file(
    store: SQLiteKeysetStore, input_path: Any, output_path: Any, options: Any, identity: Any = None
) -> dict[str, Any]:
    source, target, name = _paths(input_path, output_path)
    parsed = _options(name, options)
    adapter = _adapter(name, parsed)
    input_identity, output_identity = _identities(identity)
    with _output_directory(target, output_identity) as directory:
        original = _read(source, name, input_identity)
        restore_options = {field: parsed[field] for field in _RESTORE_OPTIONS.get(name, ()) if field in parsed}
        if name in {"image", "pdf"}:
            parsed = _run_adapter(media.review_regions, original, name, parsed)
            mask, restore = adapter.veil, adapter.unveil
        else:
            mask, restore = adapter.pseudonymize, adapter.restore
        if name == "image":
            # Reject an oversized result before image.veil writes the original to the keyset.
            _check_document(_run_adapter(adapter.redact, original, **parsed), name)
        masked = _run_adapter(mask, original, store, **parsed)
        _check_document(masked.data, name)
        restored = _run_adapter(restore, masked.data, masked.keyset_id, store, **restore_options)
        exact = restored == original if name in {"csv", "markdown", "image", "pdf"} else None
        if exact is False:
            raise RpcError("FILE_ROUND_TRIP_FAILED")
        _publish(directory, target.name, masked.data)
    return {"format": name, "keyset_id": masked.keyset_id, "verified": exact, "sha256": sha256(masked.data).hexdigest()}


def restore_file(
    store: SQLiteKeysetStore,
    input_path: Any,
    output_path: Any,
    options: Any,
    keyset_id: Any,
    identity: Any = None,
    expected_sha256: Any = None,
) -> dict[str, str]:
    if not isinstance(keyset_id, str) or not _KEYSET_ID.fullmatch(keyset_id):
        raise RpcError("INVALID_PARAMS")
    if expected_sha256 is not None and (not isinstance(expected_sha256, str) or not _SHA256.fullmatch(expected_sha256)):
        raise RpcError("INVALID_PARAMS")
    source, target, name = _paths(input_path, output_path)
    parsed = _options(name, options, restoring=True)
    adapter = _adapter(name, parsed)
    input_identity, output_identity = _identities(identity)
    with _output_directory(target, output_identity) as directory:
        data = _read(source, name, input_identity)
        if expected_sha256 is not None and sha256(data).hexdigest() != expected_sha256:
            raise RpcError("FILE_HASH_MISMATCH")
        restore = adapter.unveil if name in {"image", "pdf"} else adapter.restore
        restored = _run_adapter(restore, data, keyset_id, store, **parsed)
        _publish(directory, target.name, restored)
    return {"format": name, "keyset_id": keyset_id}


def media_input(descriptor: Any) -> tuple[bytes, str]:
    if not isinstance(descriptor, dict):
        raise RpcError("INVALID_PARAMS")
    if set(descriptor) == {"data", "format"}:
        name, encoded = descriptor["format"], descriptor["data"]
        if name not in ("image", "pdf") or not isinstance(encoded, str):
            raise RpcError("INVALID_PARAMS")
        if len(encoded) > ((MAX_FILE_BYTES + 2) // 3) * 4:
            raise RpcError("FILE_TOO_LARGE")
        try:
            data = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError):
            raise RpcError("INVALID_PARAMS") from None
        _check_document(data, name)
    elif set(descriptor) == {"input", "identity"}:
        source = _absolute_path(descriptor["input"])
        suffix = source.suffix.lower()
        name = "image" if suffix in {".jpg", ".jpeg"} else _FORMATS.get(suffix)
        if name not in {"image", "pdf"}:
            raise RpcError("FILE_FORMAT_UNSUPPORTED")
        identity, _ = _identities({"input": descriptor["identity"], "output_parent": [0, 0]})
        data = _read(source, name, identity)
    else:
        raise RpcError("INVALID_PARAMS")
    if not file_capabilities()[name]:
        raise RpcError("FILE_FORMAT_UNAVAILABLE")
    return data, name


def preview_media(input_path: Any, page: Any, identity: Any) -> dict[str, Any]:
    return _run_adapter(media.preview, *media_input({"input": input_path, "identity": identity}), page)
