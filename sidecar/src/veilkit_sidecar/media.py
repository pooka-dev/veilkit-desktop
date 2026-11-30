"""Review raster regions with a disposable, bundled Vision recognizer."""

import base64
import csv
import json
import math
import os
import subprocess
import sys
from contextlib import closing
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from typing import Any

from .errors import RpcError

_SCALE = 10_000
_MAX_PAGES = 250
_MAX_REGIONS = 2000
_PDF_PAGE_PIXELS = 8_000_000
_PDF_TOTAL_PIXELS = 32_000_000
_POLICY_PADDING = {"image": 2, "pdf": 4}


def recognize(data: bytes):
    """Call the platform recognizer. OCR children only receive normalized PNG bytes."""
    if sys.platform == "win32":
        python = Path(sys.executable)
        root = python.parents[1] if python.parent.name == "python" else python.parents[2]
        worker = root / "windows-ocr.exe"
        if not worker.is_file():
            return _tesseract(data, root)
        try:
            return _native_words(worker, data, timeout=6)
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError):
            return _tesseract(data, root)

    worker = Path(sys.executable).parents[2] / "vision-ocr"
    if not worker.is_file():
        raise RpcError("OCR_UNAVAILABLE")
    try:
        return _native_words(worker, data, timeout=12)
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError) as exc:
        raise RpcError("OCR_FAILED") from exc


def _run_ocr(arguments: list[str], data: bytes, timeout: int) -> bytes:
    windows = sys.platform == "win32"
    result = subprocess.run(
        arguments,
        input=data,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env={name: os.environ[name] for name in ("SystemRoot", "TEMP", "TMP") if name in os.environ}
        if windows
        else {"PATH": "/usr/bin:/bin"},
        creationflags=0x08000000 if windows else 0,  # CREATE_NO_WINDOW
        timeout=timeout,
        check=True,
    )
    if len(result.stdout) > 2 * 1024 * 1024:
        raise ValueError("OCR output limit")
    return result.stdout


def _native_words(worker: Path, data: bytes, timeout: int):
    from veilkit import ocr

    words = json.loads(_run_ocr([str(worker)], data, timeout))
    return tuple(ocr.Word(word["text"], tuple(word["bounds"]), word["line"], word["confidence"]) for word in words)


def _tesseract(data: bytes, root: Path):
    from veilkit import ocr

    candidates = [root / "tesseract"]
    program_files = os.environ.get("PROGRAMW6432") or os.environ.get("PROGRAMFILES")
    if program_files and Path(program_files).is_absolute():
        candidates.append(Path(program_files) / "Tesseract-OCR")
    for directory in candidates:
        models = directory / "tessdata"
        worker = directory / "tesseract.exe"
        if worker.is_file() and all((models / f"{lang}.traineddata").is_file() for lang in ("kor", "eng")):
            break
    else:
        raise RpcError("OCR_UNAVAILABLE")
    try:
        raw = _run_ocr(
            [
                str(worker),
                "stdin",
                "stdout",
                "--tessdata-dir",
                str(models),
                "-l",
                "kor+eng",
                "--psm",
                "3",
                "-c",
                "tessedit_create_tsv=1",
            ],
            data,
            timeout=12,
        )
        words = []
        current_line = None
        line = 0
        for row in csv.DictReader(raw.decode("utf-8").splitlines(), delimiter="\t", quoting=csv.QUOTE_NONE):
            if row["level"] != "5" or not (text := (row["text"] or "").strip()):
                continue
            key = (row["page_num"], row["block_num"], row["par_num"], row["line_num"])
            if key != current_line:
                line += 1
                current_line = key
            x, y, width, height = (int(row[key]) for key in ("left", "top", "width", "height"))
            confidence = max(0.0, min(1.0, float(row["conf"]) / 100))
            if width > 0 and height > 0:
                words.append(ocr.Word(text, (x, y, x + width, y + height), line, confidence))
            if len(words) > 4096 or len(text) > 1024:
                raise ValueError("OCR output limit")
        return tuple(words)
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError) as exc:
        raise RpcError("OCR_FAILED") from exc


def _pdf_sizes(data: bytes) -> list[tuple[float, float]]:
    import pypdfium2

    try:
        with closing(pypdfium2.PdfDocument(data)) as document:
            if not 1 <= len(document) <= _MAX_PAGES:
                raise RpcError("MEDIA_TOO_LARGE")
            sizes = []
            for index in range(len(document)):
                with closing(document[index]) as page:
                    sizes.append(page.get_size())
            if any(not math.isfinite(value) or value <= 0 for size in sizes for value in size):
                raise RpcError("FILE_INVALID")
            # VeilKit renders PDF at two pixels per displayed page unit.
            pixels = [math.ceil(width * 2) * math.ceil(height * 2) for width, height in sizes]
            if max(pixels) > _PDF_PAGE_PIXELS or sum(pixels) > _PDF_TOTAL_PIXELS:
                raise RpcError("MEDIA_TOO_LARGE")
            return sizes
    except pypdfium2.PdfiumError as exc:
        raise RpcError("FILE_INVALID") from exc


def image_pixels(data: bytes):
    from PIL import Image, ImageOps
    from veilkit import image

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        source = image.parse(data)
    elif data.startswith(b"\xff\xd8"):
        try:
            with Image.open(BytesIO(data), formats=("JPEG",)) as jpeg:
                if jpeg.width * jpeg.height > 16_000_000:
                    raise RpcError("MEDIA_TOO_LARGE")
                source = ImageOps.exif_transpose(jpeg, in_place=False)
        except (OSError, Image.DecompressionBombError) as exc:
            raise RpcError("FILE_INVALID") from exc
    else:
        raise RpcError("FILE_INVALID")

    with source:
        if "A" not in source.getbands() and "transparency" not in source.info:
            return source.convert("RGB")
        # Composite transparent PNG pixels onto white before sharing.
        with source.convert("RGBA") as rgba:
            background = Image.new("RGB", rgba.size, "white")
            background.paste(rgba, mask=rgba.getchannel("A"))
            return background


def _dimensions(data: bytes, name: str) -> list[tuple[float, float]]:
    if name == "pdf":
        return _pdf_sizes(data)
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise RpcError("FILE_INVALID")
    from veilkit import image

    with image.parse(data) as pixels:
        return [pixels.size]


def _normalized(region, width: float, height: float) -> list[int]:
    return [
        max(0, math.floor(region.left / width * _SCALE)),
        max(0, math.floor(region.top / height * _SCALE)),
        min(_SCALE, math.ceil(region.right / width * _SCALE)),
        min(_SCALE, math.ceil(region.bottom / height * _SCALE)),
    ]


def preview(data: bytes, name: str, page: Any) -> dict[str, Any]:
    from PIL import Image
    from veilkit import DetectionPolicy, image, ocr

    if type(page) is not int:
        raise RpcError("INVALID_PARAMS")
    source_digest = sha256(data).hexdigest()
    if name == "image" and data.startswith(b"\xff\xd8"):
        with image_pixels(data) as pixels:
            pixels.thumbnail((2200, 2200))
            normalized = BytesIO()
            pixels.save(normalized, "PNG")
            data = normalized.getvalue()
    dimensions = _dimensions(data, name)
    if not 0 <= page < len(dimensions):
        raise RpcError("INVALID_PARAMS")
    width, height = dimensions[page]
    status = "ready"
    thumbnail = BytesIO()
    thumbnail_size = (0, 0)

    def capture(png):
        nonlocal status, thumbnail_size
        with Image.open(BytesIO(png)) as pixels:
            pixels.thumbnail((1400, 1400))
            pixels.convert("RGB").save(thumbnail, "JPEG", quality=88)
            thumbnail_size = pixels.size
        try:
            return recognize(png)
        except RpcError as error:
            status = "unavailable" if error.name == "OCR_UNAVAILABLE" else "failed"
            return ()

    policy = DetectionPolicy(languages=("ko", "en"))
    options = {"recognizer": capture, "policy": policy, "padding": _POLICY_PADDING[name]}
    if name == "pdf":
        from veilkit.documents import pdf

        options["pages"] = [page]
        engine = pdf
    else:
        engine = image
    try:
        matches = engine.preview_ocr(data, **options)
    except ocr.OCRError as exc:
        if not thumbnail_size[0]:
            raise RpcError("OCR_FAILED") from exc
        status, matches = "failed", ()
    if len(matches) > _MAX_REGIONS:
        status, matches = "failed", ()
    return {
        "page": page,
        "pages": len(dimensions),
        "width": thumbnail_size[0],
        "height": thumbnail_size[1],
        "preview": base64.b64encode(thumbnail.getvalue()).decode("ascii"),
        "source_digest": source_digest,
        "ocr_status": status,
        "regions": [{"kind": match.kind, "bounds": _normalized(match.region, width, height)} for match in matches],
    }


def review_regions(data: bytes, name: str, options: dict[str, Any]) -> dict[str, Any]:
    from veilkit import image

    if name == "pdf":
        from veilkit.documents import pdf

    if set(options) != {"source_digest", "reviewed_pages", "regions"}:
        raise RpcError("REVIEW_REQUIRED")
    if options["source_digest"] != sha256(data).hexdigest():
        raise RpcError("REVIEW_SOURCE_CHANGED")
    dimensions = _dimensions(data, name)
    pages = options["reviewed_pages"]
    if (
        not isinstance(pages, list)
        or len(pages) != len(dimensions)
        or any(type(page) is not int for page in pages)
        or sorted(pages) != list(range(len(dimensions)))
    ):
        raise RpcError("REVIEW_REQUIRED")
    raw = options["regions"]
    if not isinstance(raw, list) or not 1 <= len(raw) <= _MAX_REGIONS:
        raise RpcError("REVIEW_REQUIRED")
    regions = []
    for item in raw:
        if not isinstance(item, dict) or set(item) != {"page", "bounds"}:
            raise RpcError("INVALID_PARAMS")
        page, bounds = item["page"], item["bounds"]
        if type(page) is not int or not 0 <= page < len(dimensions):
            raise RpcError("INVALID_PARAMS")
        bounds = approved_bounds(bounds)
        width, height = dimensions[page]
        left, top, right, bottom = (
            (value / _SCALE) * extent for value, extent in zip(bounds, (width, height, width, height), strict=True)
        )
        if name == "image":
            regions.append(image.Region(math.floor(left), math.floor(top), math.ceil(right), math.ceil(bottom)))
        else:
            regions.append(pdf.Region(page, left, top, right, bottom))
    return {"regions": regions, **({"padding": 0} if name == "image" else {})}


def approved_bounds(bounds: Any) -> list[int]:
    if (
        not isinstance(bounds, list)
        or len(bounds) != 4
        or any(type(value) is not int or not 0 <= value <= _SCALE for value in bounds)
        or bounds[0] >= bounds[2]
        or bounds[1] >= bounds[3]
    ):
        raise RpcError("INVALID_PARAMS")
    return bounds
