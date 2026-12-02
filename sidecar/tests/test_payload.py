import base64
import ctypes
import unittest
from contextlib import closing
from hashlib import sha256
from io import BytesIO
from unittest.mock import patch

from veilkit import ocr

try:
    import pypdfium2 as pdfium
    from PIL import Image
except ModuleNotFoundError as exc:
    if exc.name not in {"pypdfium2", "PIL"}:
        raise
    raise unittest.SkipTest("Install the sidecar media extra") from exc

from veilkit_sidecar.errors import RpcError
from veilkit_sidecar.methods import Session


def _input(data, format_name):
    return {"format": format_name, "data": base64.b64encode(data).decode("ascii")}


def _pdf(*, cover=None):
    output = BytesIO()
    raw = pdfium.raw
    with closing(pdfium.PdfDocument.new()) as document:
        for digital, raster in ((True, False), (False, True), (True, True)):
            with closing(document.new_page(440, 180)) as page:
                if digital:
                    obj = raw.FPDFPageObj_NewTextObj(document, b"Helvetica", 12)
                    text = b"Contact: sample@example.org. Literal: [placeholder_1]"
                    encoded = (ctypes.c_ushort * (len(text) + 1))(*text, 0)
                    assert raw.FPDFText_SetText(obj, encoded)
                    raw.FPDFPageObj_Transform(obj, 1, 0, 0, 1, 10, 150)
                    if cover == "transparent":
                        assert raw.FPDFPageObj_SetFillColor(obj, 0, 0, 0, 0)
                    if cover == "white":
                        assert raw.FPDFPageObj_SetFillColor(obj, 255, 255, 255, 255)
                    page.insert_obj(pdfium.PdfObject(obj))
                if raster:
                    with (
                        Image.new("RGB", (250, 100), "white") as image,
                        closing(pdfium.PdfBitmap.from_pil(image)) as bitmap,
                    ):
                        obj = pdfium.PdfImage.new(document)
                        obj.set_bitmap(bitmap)
                        obj.set_matrix(pdfium.PdfMatrix(250, 0, 0, 100, 0, 0))
                        page.insert_obj(obj)
                if cover == "box" and digital:
                    box = raw.FPDFPageObj_CreateNewRect(8, 140, 235, 25)
                    assert raw.FPDFPageObj_SetFillColor(box, 0, 0, 0, 255)
                    assert raw.FPDFPath_SetDrawMode(box, raw.FPDF_FILLMODE_WINDING, 0)
                    page.insert_obj(pdfium.PdfObject(box))
                if cover == "stroke" and digital:
                    line = raw.FPDFPageObj_CreateNewPath(8, 154)
                    assert raw.FPDFPath_LineTo(line, 400, 154)
                    assert raw.FPDFPageObj_SetStrokeWidth(line, 40)
                    assert raw.FPDFPageObj_SetStrokeColor(line, 0, 0, 0, 255)
                    assert raw.FPDFPath_SetDrawMode(line, raw.FPDF_FILLMODE_NONE, 1)
                    page.insert_obj(pdfium.PdfObject(line))
                page.gen_content()
        document.save(output)
    return output.getvalue()


class PayloadTests(unittest.TestCase):
    def test_ai_payload_applies_opt_in_finance_and_restores_full_span(self):
        original = "NH 프라임한국 1000-0000-0000-0000\u00a0９입니다."
        session = Session()
        params = {"media": _input(_pdf(), "pdf"), "dictionary": []}
        with patch("veilkit_sidecar.payload._pages", side_effect=lambda *_: [(original, "native", False)]):
            default = session.dispatch("prepare_payload", params)
            self.assertIn(original, default["text"])
            self.assertEqual(default["substitutions"], 0)
            masked = session.dispatch("prepare_payload", {**params, "korean_finance": True})
            self.assertRegex(masked["text"], r"\[카드_1_[a-f0-9]{12}\]입니다\.$")
            with self.assertRaisesRegex(RpcError, "INVALID_PARAMS"):
                session.dispatch("prepare_payload", {**params, "korean_finance": "true"})
        restored = session.dispatch("restore_payload", {"id": masked["id"], "text": masked["text"]})
        self.assertTrue(restored["text"].endswith(original))

    def test_mixed_document_prefers_text_and_reuses_exact_tokens_across_pages(self):
        source = _input(_pdf(), "pdf")
        word = ocr.Word("sample@example.org", (10, 20, 85, 40), 0)
        extra = ocr.Word("010-1234-5678", (10, 60, 90, 80), 1)
        session = Session()
        native_row = ocr.Word("Contact: sample@example.org. Literal: [placeholder_1]", (10, 20, 85, 40), 0)
        with patch("veilkit_sidecar.media.recognize", side_effect=((word, extra), (native_row, extra))) as recognize:
            draft = session.dispatch("prepare_payload", {"media": source, "dictionary": []})
        self.assertEqual(recognize.call_count, 2)
        self.assertEqual(draft["pages"], ["text", "ocr", "mixed"])
        self.assertEqual(draft["substitutions"], 2)
        suffix = draft["id"][:12]
        email = f"[이메일_1_{suffix}]"
        phone = f"[연락처_1_{suffix}]"
        unknown = f"[이메일_99_{suffix}]"
        self.assertEqual(draft["text"].count(email), 3)
        self.assertNotIn("sample@example.org", draft["text"])
        self.assertNotIn("010-1234-5678", draft["text"])
        self.assertEqual(
            session.dispatch("restore_payload", {"id": draft["id"], "text": f"{email} {unknown} {phone}"}),
            {"text": f"sample@example.org {unknown} 010-1234-5678", "restored": 2},
        )
        with patch("veilkit_sidecar.media.recognize", side_effect=RpcError("OCR_UNAVAILABLE")):
            second = session.dispatch("prepare_payload", {"media": source, "dictionary": []})
        self.assertEqual(second["pages"], ["text", "unavailable", "unavailable"])
        self.assertEqual(
            session.dispatch("restore_payload", {"id": second["id"], "text": email}),
            {"text": email, "restored": 0},
        )
        with self.assertRaisesRegex(RpcError, "PAYLOAD_EXPIRED"):
            session.dispatch("restore_payload", {"id": draft["id"], "text": email})

    def test_covered_pdf_text_does_not_enter_the_text_draft(self):
        for cover in ("box", "stroke", "transparent", "white"):
            with self.subTest(cover=cover), patch("veilkit_sidecar.media.recognize", return_value=()) as recognize:
                source = _input(_pdf(cover=cover), "pdf")
                draft = Session().dispatch("prepare_payload", {"media": source, "dictionary": []})
                self.assertEqual(recognize.call_count, 3)
                self.assertEqual(draft["pages"], ["no_text", "no_text", "no_text"])
                self.assertNotIn("Contact", draft["text"])
                self.assertEqual(draft["substitutions"], 0)

    def test_jpeg_export_masks_before_resize_and_rejects_stale_regions(self):
        png = BytesIO()
        with Image.new("RGB", (1500, 1000), "white") as pixels:
            pixels.paste("red", (480, 380, 720, 620))
            pixels.save(png, "PNG")
        data = png.getvalue()
        params = {
            "media": _input(data, "image"),
            "page": 0,
            "digest": sha256(data).hexdigest(),
            "bounds": [[3100, 3700, 4900, 6300]],
        }
        session = Session()
        encoded = session.dispatch("export_payload_image", params)
        with Image.open(BytesIO(base64.b64decode(encoded))) as result:
            self.assertEqual(result.format, "JPEG")
            self.assertEqual(result.width, 1024)
            self.assertLess(max(result.getpixel((410, 340))), 8)
            self.assertGreater(min(result.getpixel((195, 340))), 245)
            self.assertNotIn("exif", result.info)
        with self.assertRaisesRegex(RpcError, "REVIEW_SOURCE_CHANGED"):
            session.dispatch("export_payload_image", {**params, "digest": "a" * 64})

    def test_korean_dictionary_replaces_repeated_names_without_reusing_literals(self):
        png = BytesIO()
        with Image.new("RGB", (150, 100), "white") as pixels:
            pixels.save(png, "PNG")
        lines = (
            ocr.Word("[사전_1_aaaaaaaaaaaa]", (10, 10, 60, 20), 0),
            ocr.Word("홍테스트", (10, 30, 60, 40), 1),
            ocr.Word("홍테스트", (10, 50, 60, 60), 2),
        )
        with (
            patch("veilkit_sidecar.media.recognize", return_value=lines),
            patch("veilkit_sidecar.payload.token_hex", return_value="a" * 32),
        ):
            result = Session().dispatch(
                "prepare_payload",
                {
                    "media": _input(png.getvalue(), "image"),
                    "dictionary": ["홍테스트"],
                },
            )
        self.assertEqual(result["text"], "[사전_1_aaaaaaaaaaaa]\n[사전_2_aaaaaaaaaaaa]\n[사전_2_aaaaaaaaaaaa]")
        self.assertEqual(result["substitutions"], 1)
