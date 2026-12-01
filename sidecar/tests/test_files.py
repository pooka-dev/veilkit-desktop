import os
import unittest
import warnings
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile

from support import StoreCase, call, error_name, result

EMAIL = "synthetic@example.org"


class FileTest(StoreCase, unittest.TestCase):
    def round_trip(self, source: Path, options: dict | None = None, restore_options: dict | None = None) -> tuple:
        original = source.read_bytes()
        masked = source.with_stem("masked")
        restored = source.with_stem("restored")
        reply = result(
            self.session, "mask_file", {"input": str(source), "output": str(masked), "options": options or {}}
        )
        self.assertRegex(reply["keyset_id"], "^[a-f0-9]{32}$")
        self.assertEqual(source.read_bytes(), original)
        result(
            self.session,
            "restore_file",
            {
                "input": str(masked),
                "output": str(restored),
                "keyset_id": reply["keyset_id"],
                "options": restore_options or {},
            },
        )
        return reply, masked, restored

    def require_format(self, name: str) -> None:
        if not result(self.session, "capabilities")["formats"][name]:
            self.skipTest(f"Install file extras for {name}")

    def test_csv_preserves_bytes_with_header_disabled_and_one_based_scope(self) -> None:
        self.require_format("csv")
        source = Path(self.directory.name) / "input.csv"
        source.write_bytes(f'\ufeff"name, sample",{EMAIL}\r\n'.encode())
        reply, masked, restored = self.round_trip(source, {"header": False, "columns": [2, 2]}, {"header": False})
        self.assertTrue(reply["verified"])
        self.assertNotIn(EMAIL.encode(), masked.read_bytes())
        self.assertEqual(restored.read_bytes(), source.read_bytes())

    def test_csv_with_normalized_line_endings_is_not_published_as_byte_exact(self) -> None:
        self.require_format("csv")
        source = Path(self.directory.name) / "input.csv"
        source.write_bytes(f"Contact\n{EMAIL}\n".encode())
        target = source.with_stem("masked")
        params = {"input": str(source), "output": str(target), "options": {}}
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_ROUND_TRIP_FAILED")
        self.assertFalse(target.exists())

    def test_markdown_preserves_bytes(self) -> None:
        self.require_format("markdown")
        source = Path(self.directory.name) / "입력.md"
        source.write_bytes(f"# 문의\r\n\r\n담당: **{EMAIL}**\r\n".encode())
        reply, masked, restored = self.round_trip(source)
        self.assertTrue(reply["verified"])
        self.assertNotIn(EMAIL.encode(), masked.read_bytes())
        self.assertEqual(restored.read_bytes(), source.read_bytes())

    def test_docx_restores_sample_and_opens(self) -> None:
        self.require_format("docx")
        from docx import Document

        source = Path(self.directory.name) / "input.docx"
        document = Document()
        document.add_paragraph(EMAIL)
        document.save(source)
        reply, masked, restored = self.round_trip(source)
        self.assertIsNone(reply["verified"])
        self.assertNotIn(EMAIL, Document(masked).paragraphs[0].text)
        self.assertEqual(Document(restored).paragraphs[0].text, EMAIL)

    def test_hwpx_restores_section_and_opens_as_a_zip_package(self) -> None:
        self.require_format("hwpx")
        source = Path(self.directory.name) / "input.hwpx"
        section = "Contents/section0.xml"
        namespace = "http://www.hancom.co.kr/hwpml/2011"
        with ZipFile(source, "w") as archive:
            archive.writestr("mimetype", b"application/hwp+zip")
            archive.writestr(
                "META-INF/container.xml",
                '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                '<rootfiles><rootfile full-path="Contents/content.hpf"/></rootfiles></container>',
            )
            archive.writestr(
                "Contents/content.hpf",
                '<package xmlns="http://www.idpf.org/2007/opf/"><manifest>'
                '<item id="section0" href="section0.xml"/></manifest>'
                '<spine><itemref idref="section0"/></spine></package>',
            )
            archive.writestr(
                section,
                f'<hs:sec xmlns:hs="{namespace}/section" xmlns:hp="{namespace}/paragraph">'
                f"<hp:p><hp:run><hp:t>{EMAIL}</hp:t></hp:run></hp:p></hs:sec>",
            )
        _, masked, restored = self.round_trip(source)
        with ZipFile(masked) as archive:
            self.assertNotIn(EMAIL.encode(), archive.read(section))
        with ZipFile(restored) as archive:
            self.assertIsNone(archive.testzip())
            self.assertIn(EMAIL.encode(), archive.read(section))

    def test_xlsx_all_cells_restores_values_and_types(self) -> None:
        self.require_format("xlsx")
        from openpyxl import Workbook, load_workbook

        source = Path(self.directory.name) / "input.xlsx"
        workbook = Workbook()
        workbook.active.append(["contact", "count"])
        workbook.active.append([EMAIL, 42])
        workbook.save(source)
        _, masked, restored = self.round_trip(source, {"mode": "all_cells", "rows": [2, 2], "columns": [1, 2]})
        self.assertNotEqual(load_workbook(masked).active["A2"].value, EMAIL)
        sheet = load_workbook(restored).active
        self.assertEqual((sheet["A1"].value, sheet["A2"].value, sheet["B2"].value), ("contact", EMAIL, 42))

    def test_xlsx_finance_policy_is_opt_in_and_restores_scoped_cells(self) -> None:
        self.require_format("xlsx")
        from openpyxl import Workbook, load_workbook

        account = "이체 119-77-123456 국민인가요?"
        card = "NH 프라임한국 1000-0000-0000-0000\u00a0９입니다."
        source = Path(self.directory.name) / "input.xlsx"
        workbook = Workbook()
        workbook.active.append(["메모", "금액", "계산"])
        workbook.active.append([account, 42000, "=B2*2"])
        workbook.active.append([card, 12000, "=B3*2"])
        workbook.active.append(["국민 110-123-123456", 13000, "=B4*2"])
        workbook.create_sheet("repeat")["A1"] = card
        workbook.save(source)
        scoped = {"columns": [1, 1], "rows": [2, 3]}
        default = source.with_stem("default")
        params = {"input": str(source), "output": str(default)}
        self.assertEqual(
            error_name(call(self.session, "mask_file", {**params, "options": {**scoped, "korean_finance": 1}})),
            "INVALID_PARAMS",
        )
        self.assertFalse(default.exists())
        result(self.session, "mask_file", {**params, "options": scoped})
        self.assertEqual(load_workbook(default).active["A3"].value, card)

        _, masked, restored = self.round_trip(source, {**scoped, "korean_finance": True})
        masked_workbook = load_workbook(masked)
        sheet = masked_workbook.active
        self.assertRegex(sheet["A2"].value, r"^이체 \[\[veilkit:[a-f0-9]{32}:\d+\]\]인가요\?$")
        self.assertRegex(sheet["A3"].value, r"^\[\[veilkit:[a-f0-9]{32}:\d+\]\]입니다\.$")
        self.assertEqual(masked_workbook["repeat"]["A1"].value, sheet["A3"].value)
        self.assertEqual(
            [sheet["A4"].value, sheet["B2"].value, sheet["C2"].value], ["국민 110-123-123456", 42000, "=B2*2"]
        )
        recovered = load_workbook(restored)
        self.assertEqual(recovered.sheetnames, workbook.sheetnames)
        for original, restored_sheet in zip(workbook.worksheets, recovered.worksheets, strict=True):
            self.assertEqual(list(restored_sheet.values), list(original.values))
        self.assertEqual(recovered.active["B2"].data_type, "n")
        self.assertEqual(recovered.active["C2"].data_type, "f")

    def test_rejects_existing_output_and_input_symlink(self) -> None:
        self.require_format("csv")
        source = Path(self.directory.name) / "input.csv"
        source.write_bytes(EMAIL.encode())
        link = source.with_stem("link")
        link.symlink_to(source)
        target = source.with_stem("output")
        target.symlink_to(source.with_stem("absent"))
        params = {"input": str(source), "output": str(target), "options": {}}
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_EXISTS")
        self.assertTrue(target.is_symlink())
        target.unlink()
        params["input"] = str(link)
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_UNAVAILABLE")
        self.assertEqual(source.read_bytes(), EMAIL.encode())
        self.assertFalse(target.exists())

    def test_rejects_large_files_and_zip_packages_before_processing(self) -> None:
        self.require_format("docx")
        source = Path(self.directory.name) / "input.docx"
        target = source.with_stem("output")
        params = {"input": str(source), "output": str(target), "options": {}}
        with source.open("wb") as stream:
            stream.truncate(16 * 1024 * 1024 + 1)
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_TOO_LARGE")
        with ZipFile(source, "w", compression=ZIP_DEFLATED) as archive:
            for index in range(2049):
                archive.writestr(f"entry-{index}", b"")
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_TOO_LARGE")
        self.assertFalse(target.exists())

    def test_rejects_missing_keyset_without_creating_output(self) -> None:
        self.require_format("markdown")
        source = Path(self.directory.name) / "input.md"
        source.write_text("# Sample", encoding="utf-8")
        target = source.with_stem("output")
        reply = call(
            self.session,
            "restore_file",
            {"input": str(source), "output": str(target), "options": {}, "keyset_id": "0" * 32},
        )
        self.assertEqual(error_name(reply), "FILE_KEYSET_MISSING")
        self.assertFalse(target.exists())

    def test_rejects_masked_output_that_would_exceed_the_restore_limit(self) -> None:
        self.require_format("markdown")
        source = Path(self.directory.name) / "small.md"
        target = source.with_stem("masked")
        source.write_text(f"# Sample\n\n{EMAIL}\n")
        with patch("veilkit_sidecar.files.MAX_FILE_BYTES", source.stat().st_size):
            params = {"input": str(source), "output": str(target), "options": {}}
            self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_TOO_LARGE")
        self.assertFalse(target.exists())

    def test_rejects_replaced_source_or_destination_parent(self) -> None:
        self.require_format("markdown")
        root = Path(self.directory.name)
        source = root / "input.md"
        output = root / "selected"
        output.mkdir()
        source.write_text(f"# Sample\n\n{EMAIL}\n")
        source_stat, output_stat = source.stat(), output.stat()
        params = {
            "input": str(source),
            "output": str(output / "masked.md"),
            "options": {},
            "identity": {
                "input": [source_stat.st_dev, source_stat.st_ino],
                "output_parent": [output_stat.st_dev, output_stat.st_ino],
            },
        }
        source.rename(root / "original.md")
        source.write_text("# Replacement\n")
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_UNAVAILABLE")
        (root / "original.md").replace(source)
        output.rename(root / "moved")
        output.mkdir()
        self.assertEqual(error_name(call(self.session, "mask_file", params)), "FILE_UNAVAILABLE")
        self.assertFalse(list(output.iterdir()))
        self.assertFalse(list((root / "moved").iterdir()))

    def test_adapter_warnings_do_not_expose_input(self) -> None:
        self.require_format("xlsx")
        from openpyxl import Workbook, load_workbook
        from openpyxl.workbook.defined_name import DefinedName

        source = Path(self.directory.name) / "input.xlsx"
        workbook = Workbook()
        workbook.active.append(["contact"])
        workbook.active.append([EMAIL])
        workbook.active.defined_names.add(DefinedName("_xlnm.Print_Area", attr_text=EMAIL))
        workbook.save(source)
        with warnings.catch_warnings(record=True) as emitted:
            warnings.simplefilter("always")
            load_workbook(source)
        self.assertTrue(any(EMAIL in str(warning.message) for warning in emitted))

        capture = StringIO()
        with warnings.catch_warnings(), redirect_stderr(capture):
            warnings.simplefilter("always")
            self.round_trip(source)
        self.assertNotIn(EMAIL, capture.getvalue())

    def test_output_folder_rename_does_not_leave_cleartext_temporary_file(self) -> None:
        self.require_format("csv")
        root = Path(self.directory.name)
        source = root / "input.csv"
        source.write_bytes(f"Contact\r\n{EMAIL}\r\n".encode())
        reply, masked, _ = self.round_trip(source)
        target_dir = root / "first"
        target_dir.mkdir()
        moved_dir = root / "second"
        link = os.link

        def move_then_link(*args, **kwargs):
            target_dir.rename(moved_dir)
            target_dir.mkdir()
            return link(*args, **kwargs)

        with patch("veilkit_sidecar.files.os.link", move_then_link):
            result(
                self.session,
                "restore_file",
                {
                    "input": str(masked),
                    "output": str(target_dir / "output.csv"),
                    "options": {},
                    "keyset_id": reply["keyset_id"],
                },
            )
        self.assertFalse(list(target_dir.iterdir()))
        self.assertEqual(list(moved_dir.iterdir()), [moved_dir / "output.csv"])
        self.assertEqual((moved_dir / "output.csv").read_bytes(), source.read_bytes())
