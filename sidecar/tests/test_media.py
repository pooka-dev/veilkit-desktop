import base64
import random
import sqlite3
import unittest
from contextlib import closing
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from veilkit import SQLiteKeysetStore, ocr

try:
    import pypdfium2
    from PIL import Image
except ModuleNotFoundError as exc:
    if exc.name not in {"pypdfium2", "PIL"}:
        raise
    raise unittest.SkipTest("Install the sidecar files extra") from exc

from veilkit_sidecar import files
from veilkit_sidecar.errors import RpcError


class MediaReviewTests(unittest.TestCase):
    def test_png_preview_gate_and_exact_restore(self):
        with TemporaryDirectory() as temporary:
            directory = Path(temporary)
            source = directory / "sample.png"
            masked = directory / "masked.png"
            restored = directory / "restored.png"
            with Image.new("RGB", (100, 80), "white") as pixels:
                pixels.save(source)
            identity = [source.stat().st_dev, source.stat().st_ino]
            recognized = ocr.Word("sample@example.org", (10, 20, 80, 40), 0, 0.95)
            with patch("veilkit_sidecar.media.recognize", return_value=(recognized,)):
                review = files.preview_media(str(source), 0, identity)
            self.assertEqual(review["regions"], [{"kind": "EMAIL", "bounds": [800, 2250, 8200, 5250]}])
            self.assertNotIn("sample@example.org", repr(review))
            with Image.open(BytesIO(base64.b64decode(review["preview"]))) as thumbnail:
                self.assertEqual(thumbnail.size, (100, 80))

            approval = {
                "source_digest": review["source_digest"],
                "reviewed_pages": [0],
                "regions": [{"page": 0, "bounds": [1000, 2000, 3000, 4000]}],
            }
            store = SQLiteKeysetStore(directory / "store.sqlite3", key=bytes(32))
            original = source.read_bytes()
            source.write_bytes(original + b"modified")
            with self.assertRaisesRegex(RpcError, "REVIEW_SOURCE_CHANGED"):
                files.mask_file(store, str(source), str(masked), approval)
            self.assertFalse(masked.exists())
            source.write_bytes(original)
            result = files.mask_file(store, str(source), str(masked), approval)
            self.assertTrue(result["verified"])
            with Image.open(masked) as pixels:
                self.assertEqual(pixels.getpixel((10, 16)), (0, 0, 0))
                self.assertEqual(pixels.getpixel((9, 16)), (255, 255, 255))
            files.restore_file(store, str(masked), str(restored), {}, result["keyset_id"])
            self.assertEqual(restored.read_bytes(), original)

    def test_pdf_requires_all_pages_and_can_use_manual_areas(self):
        with TemporaryDirectory() as temporary:
            directory = Path(temporary)
            source = directory / "sample.pdf"
            masked = directory / "masked.pdf"
            restored = directory / "restored.pdf"
            with closing(pypdfium2.PdfDocument.new()) as document:
                document.new_page(120, 220).close()
                document.new_page(220, 120).close()
                document.save(source)
            identity = [source.stat().st_dev, source.stat().st_ino]

            with patch("veilkit_sidecar.media.recognize", side_effect=RpcError("OCR_UNAVAILABLE")):
                review = files.preview_media(str(source), 1, identity)
            self.assertEqual((review["page"], review["pages"], review["ocr_status"]), (1, 2, "unavailable"))
            self.assertEqual((review["width"], review["height"]), (440, 240))
            store = SQLiteKeysetStore(directory / "store.sqlite3", key=bytes(32))
            approval = {
                "source_digest": review["source_digest"],
                "reviewed_pages": [1],
                "regions": [{"page": 1, "bounds": [1000, 1500, 9000, 9500]}],
            }
            with self.assertRaisesRegex(RpcError, "REVIEW_REQUIRED"):
                files.mask_file(store, str(source), str(masked), approval)
            self.assertFalse(masked.exists())
            approval["reviewed_pages"] = [0, 1]
            result = files.mask_file(store, str(source), str(masked), approval)
            self.assertTrue(result["verified"])
            files.restore_file(store, str(masked), str(restored), {}, result["keyset_id"])
            self.assertEqual(restored.read_bytes(), source.read_bytes())

    def test_pdf_raster_limits_are_checked_before_review(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "oversized.pdf"
            with closing(pypdfium2.PdfDocument.new()) as document:
                for _ in range(5):
                    document.new_page(1300, 1300).close()
                document.save(path)
            identity = [path.stat().st_dev, path.stat().st_ino]
            with self.assertRaisesRegex(RpcError, "MEDIA_TOO_LARGE"):
                files.preview_media(str(path), 0, identity)

    def test_invalid_ocr_boxes_leave_a_manual_preview(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "fallback.png"
            with Image.new("RGB", (40, 40), "white") as pixels:
                pixels.save(path)
            identity = [path.stat().st_dev, path.stat().st_ino]
            invalid = ocr.Word("example@example.org", (-1, 0, 10, 10), 0)
            with patch("veilkit_sidecar.media.recognize", return_value=(invalid,)):
                review = files.preview_media(str(path), 0, identity)
            self.assertEqual(review["ocr_status"], "failed")
            self.assertEqual(review["regions"], [])
            self.assertTrue(review["preview"])

    def test_rotated_pdf_bounds_follow_display_coordinates(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "rotated.pdf"
            masked = Path(temporary) / "masked.pdf"
            with closing(pypdfium2.PdfDocument.new()) as document:
                with closing(document.new_page(120, 220)) as page:
                    page.set_rotation(90)
                document.save(path)
            identity = [path.stat().st_dev, path.stat().st_ino]
            recognized = ocr.Word("sample@example.org", (40, 50, 200, 80), 0, 0.95)
            with patch("veilkit_sidecar.media.recognize", return_value=(recognized,)):
                review = files.preview_media(str(path), 0, identity)
            self.assertEqual((review["width"], review["height"]), (440, 240))
            store = SQLiteKeysetStore(Path(temporary) / "keys.sqlite3", key=bytes(32))
            files.mask_file(
                store,
                str(path),
                str(masked),
                {
                    "source_digest": review["source_digest"],
                    "reviewed_pages": [0],
                    "regions": [{"page": 0, "bounds": review["regions"][0]["bounds"]}],
                },
            )
            with (
                closing(pypdfium2.PdfDocument(masked)) as document,
                closing(document[0]) as page,
                closing(page.render(scale=2)) as bitmap,
                bitmap.to_pil().convert("RGB") as pixels,
            ):
                self.assertEqual(pixels.getpixel((50, 55)), (0, 0, 0))
                self.assertEqual(pixels.getpixel((20, 80)), (255, 255, 255))

    def test_large_png_result_does_not_write_a_keyset(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "gray.png"
            masked = root / "masked.png"
            database = root / "keys.sqlite3"
            with Image.frombytes("L", (50, 50), random.Random(7).randbytes(2500)) as pixels:
                pixels.save(source)
            with patch("veilkit_sidecar.media.recognize", return_value=()):
                info = source.stat()
                review = files.preview_media(str(source), 0, [info.st_dev, info.st_ino])
            store = SQLiteKeysetStore(database, key=bytes(32))
            approval = {
                "source_digest": review["source_digest"],
                "reviewed_pages": [0],
                "regions": [{"page": 0, "bounds": [0, 0, 200, 200]}],
            }
            with (
                patch("veilkit_sidecar.files.MAX_FILE_BYTES", source.stat().st_size),
                self.assertRaisesRegex(RpcError, "FILE_TOO_LARGE"),
            ):
                files.mask_file(store, str(source), str(masked), approval)
            self.assertFalse(masked.exists())
            with closing(sqlite3.connect(database)) as connection:
                self.assertEqual(connection.execute("select count(*) from keysets").fetchone(), (0,))
