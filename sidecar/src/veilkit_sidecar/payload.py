"""Prepare editable AI text and export only reviewed, flattened image pixels."""

import math
import re
from contextlib import closing
from ctypes import c_float, c_int, c_uint
from dataclasses import dataclass, field
from hashlib import sha256
from io import BytesIO
from itertools import groupby
from secrets import token_hex
from time import monotonic

from veilkit import DetectionPolicy, detect_pii

from . import media
from .errors import RpcError

TEXT_LIMIT = 250_000
_TOKEN = re.compile(r"\[[^\[\]\s]{1,20}_[0-9]{1,6}_[a-f0-9]{12}\]")
_LABELS = {
    "EMAIL": "이메일",
    "PHONE": "연락처",
    "RRN": "주민번호",
    "ACCOUNT": "계좌",
    "CARD": "카드",
    "BIZNO": "사업자번호",
    "PASSPORT": "여권번호",
    "IP": "IP",
    "NAME": "이름",
    "ADDRESS": "주소",
    "DICTIONARY": "사전",
}


@dataclass
class Draft:
    id: str = field(default_factory=lambda: token_hex(16))
    originals: dict[str, str] = field(default_factory=dict, repr=False)

    def restore(self, text: str) -> dict:
        pattern = _TOKEN if self.originals else None
        if pattern is None:
            return {"text": text, "restored": 0}
        # Count before expanding so repeated tokens cannot amplify a small request into a large response.
        length = len(text)
        for match in pattern.finditer(text):
            length += len(self.originals.get(match[0], match[0])) - len(match[0])
            if length > TEXT_LIMIT:
                raise RpcError("INPUT_TOO_LARGE")
        count = 0

        def replace(match):
            nonlocal count
            if match[0] in self.originals:
                count += 1
            return self.originals.get(match[0], match[0])

        return {"text": pattern.sub(replace, text), "restored": count}


def _text(value: str) -> str:
    return value.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "").strip()


def _content_key(value: str) -> str:
    return re.sub(r"\s+", "", value).casefold()


def _ocr_lines(pixels, deadline: float) -> tuple[list[str], bool]:
    if monotonic() >= deadline:
        raise RpcError("OCR_FAILED")
    png = BytesIO()
    pixels.save(png, "PNG")
    words = media.recognize(png.getvalue())
    rows = [list(row) for _, row in groupby(words, key=lambda word: word.line)]
    lines = [" ".join(word.text for word in row) for row in rows]
    if not rows:
        return [], True
    left = min(word.bounds[0] for word in words)
    top = min(word.bounds[1] for word in words)
    right = max(word.bounds[2] for word in words)
    bottom = max(word.bounds[3] for word in words)
    sparse = (right - left) * (bottom - top) < pixels.width * pixels.height * 0.015
    return lines, sum(map(len, lines)) < 60 or (sparse and len(rows) <= 3)


def _pdf_raster(page, max_edge=2800):
    width, height = page.get_size()
    if not all(math.isfinite(value) and value > 0 for value in (width, height)):
        raise RpcError("FILE_INVALID")
    scale = min(2.0, max_edge / max(width, height))
    with (
        closing(page.render(scale=scale, draw_annots=True, may_draw_forms=False)) as bitmap,
        bitmap.to_pil() as pixels,
    ):
        return pixels.convert("RGB")


def _native_text(page) -> str:
    with closing(page.get_textpage()) as layer:
        if layer.count_chars() > TEXT_LIMIT:
            raise RpcError("INPUT_TOO_LARGE")
        return _text(layer.get_text_bounded())


def _pdf_content(page, raw) -> tuple[bool, bool]:
    """Identify raster content and common overlays that make the native text layer unsafe."""
    if raw.FPDFPage_GetAnnotCount(page) != 0:
        return True, True

    cover = []
    has_image = False
    for obj in reversed(list(page.get_objects())):
        if obj.type == raw.FPDF_PAGEOBJ_TEXT:
            mode = raw.FPDFTextObj_GetTextRenderMode(obj)
            fill_modes = (raw.FPDF_TEXTRENDERMODE_FILL, raw.FPDF_TEXTRENDERMODE_FILL_CLIP)
            stroke_modes = (raw.FPDF_TEXTRENDERMODE_STROKE, raw.FPDF_TEXTRENDERMODE_STROKE_CLIP)
            both_modes = (raw.FPDF_TEXTRENDERMODE_FILL_STROKE, raw.FPDF_TEXTRENDERMODE_FILL_STROKE_CLIP)
            red, green, blue, alpha = c_uint(), c_uint(), c_uint(), c_uint()
            fill_visible = mode in fill_modes + both_modes and (
                raw.FPDFPageObj_GetFillColor(obj, red, green, blue, alpha)
                and alpha.value > 0
                and min(red.value, green.value, blue.value) < 248
            )
            stroke_visible = mode in stroke_modes + both_modes and (
                raw.FPDFPageObj_GetStrokeColor(obj, red, green, blue, alpha)
                and alpha.value > 0
                and min(red.value, green.value, blue.value) < 248
            )
            if not (fill_visible or stroke_visible):
                return True, True
            if cover:
                left, bottom, right, top = obj.get_bounds()
                if any(x0 < right and x1 > left and y0 < top and y1 > bottom for x0, y0, x1, y1 in cover):
                    return True, True
        elif obj.type == raw.FPDF_PAGEOBJ_IMAGE:
            has_image = True
            cover.append(obj.get_bounds())
        elif obj.type == raw.FPDF_PAGEOBJ_PATH:
            fill, stroke = c_int(), raw.FPDF_BOOL()
            if not raw.FPDFPath_GetDrawMode(obj, fill, stroke):
                return True, True
            if fill.value != raw.FPDF_FILLMODE_NONE or stroke.value:
                x0, y0, x1, y1 = obj.get_bounds()
                width = c_float()
                if stroke.value and not raw.FPDFPageObj_GetStrokeWidth(obj, width):
                    return True, True
                margin = width.value / 2
                cover.append((x0 - margin, y0 - margin, x1 + margin, y1 + margin))
        # Prevent dense vector pages from triggering a quadratic overlap test.
        if len(cover) > 512:
            return True, True
    return has_image, False


def _pages(data: bytes, name: str, visible_only: bool):
    deadline = monotonic() + 78
    if name == "image":
        with media.image_pixels(data) as pixels:
            pixels.thumbnail((2800, 2800))
            yield _with_ocr("", pixels, deadline)
        return

    import pypdfium2 as pdfium

    try:
        with closing(pdfium.PdfDocument(data)) as document:
            if not 1 <= len(document) <= media._MAX_PAGES:
                raise RpcError("MEDIA_TOO_LARGE")
            for index in range(len(document)):
                with closing(document[index]) as page:
                    has_image, rendered_only = (True, True) if visible_only else _pdf_content(page, pdfium.raw)
                    native = "" if rendered_only else _native_text(page)
                    if native and not has_image:
                        yield native, "text", len(native) < 60
                        continue
                    if monotonic() >= deadline:
                        yield native, "incomplete", True
                        continue
                    with _pdf_raster(page) as pixels:
                        yield _with_ocr(native, pixels, deadline)
    except pdfium.PdfiumError as exc:
        raise RpcError("FILE_INVALID") from exc


def _with_ocr(native: str, pixels, deadline: float) -> tuple[str, str, bool]:
    try:
        lines, sparse = _ocr_lines(pixels, deadline)
    except RpcError as error:
        if error.name not in {"OCR_UNAVAILABLE", "OCR_FAILED"}:
            raise
        return native, "unavailable" if error.name == "OCR_UNAVAILABLE" else "incomplete", True
    if not lines:
        return native, "no_text" if not native else "mixed", not native or len(native) < 60
    if not native:
        return "\n".join(lines), "ocr", sparse
    # A scan can have an invisible text layer. Keep the native copy and append only OCR lines
    # that are not already present after normalizing case and whitespace.
    native_lines = {_content_key(line) for line in native.splitlines()}
    extra = [line for line in lines if _content_key(line) not in native_lines]
    return "\n".join([native, *extra]), "mixed", len(native) < 60 and sparse


def _pseudonymize(text: str, draft: Draft, dictionary, policy: DetectionPolicy) -> str:
    occupied = set(_TOKEN.findall(text))
    seen: dict[str, str] = {}
    counters: dict[str, int] = {}
    output: list[str] = []
    cursor = 0
    for match in detect_pii(text, dictionary=dictionary, policy=policy):
        original = text[match.start : match.end]
        token = seen.get(original)
        if token is None:
            label = _LABELS.get(match.kind, "개인정보")
            number = counters.get(label, 0)
            while True:
                number += 1
                token = f"[{label}_{number}_{draft.id[:12]}]"
                if token not in occupied:
                    break
            counters[label] = number
            draft.originals[token] = original
            seen[original] = token
        output.extend((text[cursor : match.start], token))
        cursor = match.end
    output.append(text[cursor:])
    return "".join(output)


def prepare(
    data: bytes, name: str, dictionary, *, visible_only: bool = False, korean_finance: bool = False
) -> tuple[Draft, dict]:
    sections: list[str] = []
    sources: list[str] = []
    layout = False
    length = 0
    for number, (text, source, sparse) in enumerate(_pages(data, name, visible_only), 1):
        sections.append(f"## 페이지 {number}\n\n{text}" if name == "pdf" else text)
        sources.append(source)
        layout |= sparse
        length += len(sections[-1]) + 2
        if length > TEXT_LIMIT:
            raise RpcError("INPUT_TOO_LARGE")
    draft = Draft()
    policy = DetectionPolicy(sensitive_fields=True, korean_finance=korean_finance)
    masked = _pseudonymize("\n\n".join(sections), draft, dictionary, policy).strip()
    if len(masked) > TEXT_LIMIT:
        raise RpcError("MASK_OUTPUT_TOO_LARGE")
    return draft, {
        "id": draft.id,
        "text": masked,
        "pages": sources,
        "recommended": "image" if layout else "text",
        "substitutions": len(draft.originals),
    }


def _page_raster(data: bytes, page: object):
    import pypdfium2 as pdfium

    try:
        with closing(pdfium.PdfDocument(data)) as document:
            if type(page) is not int or not 0 <= page < len(document) <= media._MAX_PAGES:
                raise RpcError("INVALID_PARAMS")
            total = len(document)
            with closing(document[page]) as pdf_page:
                return _pdf_raster(pdf_page, max_edge=2200), total
    except pdfium.PdfiumError as exc:
        raise RpcError("FILE_INVALID") from exc


def preview_layout(data: bytes, name: str, page: object) -> dict:
    if name == "image":
        return media.preview(data, name, page)

    pixels, total = _page_raster(data, page)
    with pixels:
        png = BytesIO()
        pixels.save(png, "PNG")
    result = media.preview(png.getvalue(), "image", 0)
    return {**result, "page": page, "pages": total, "source_digest": sha256(data).hexdigest()}


def jpeg(data: bytes, name: str, page: object, digest: object, bounds: object) -> bytes:
    from PIL import ImageDraw

    if digest != sha256(data).hexdigest():
        raise RpcError("REVIEW_SOURCE_CHANGED")
    if type(page) is not int or not isinstance(bounds, list) or len(bounds) > media._MAX_REGIONS:
        raise RpcError("INVALID_PARAMS")
    boxes = [media.approved_bounds(box) for box in bounds]
    if name == "pdf":
        pixels, _ = _page_raster(data, page)
    elif page == 0:
        pixels = media.image_pixels(data)
    else:
        raise RpcError("INVALID_PARAMS")
    with pixels:
        draw = ImageDraw.Draw(pixels)
        for number, box in enumerate(boxes, 1):
            left, top, right, bottom = (
                value * extent / media._SCALE for value, extent in zip(box, (*pixels.size, *pixels.size), strict=True)
            )
            # Erase at source resolution before resampling. Leave clear space for the label.
            rect = (
                max(0, math.floor(left) - 2),
                max(0, math.floor(top) - 2),
                min(pixels.width - 1, math.ceil(right) + 1),
                min(pixels.height - 1, math.ceil(bottom) + 1),
            )
            draw.rectangle(rect, fill="black")
            label = f"[MASK_{number}]"
            if right - left >= draw.textlength(label) + 6 and bottom - top >= 16:
                draw.text((rect[0] + 3, rect[1] + 1), label, fill="white")
        pixels.thumbnail((1024, 1024))
        output = BytesIO()
        pixels.save(output, "JPEG", quality=82, optimize=True)
        return output.getvalue()
