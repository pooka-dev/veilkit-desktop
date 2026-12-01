import json
import re
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

from support import SAMPLE, StoreCase, call, result

ALL_KINDS = {"EMAIL", "RRN", "BIZNO", "CARD", "PHONE", "ACCOUNT", "PASSPORT", "IP"}


def utf16(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def js_slice(text: str, start: int, end: int) -> str:
    return text.encode("utf-16-le")[start * 2 : end * 2].decode("utf-16-le")


class DetectTest(StoreCase, unittest.TestCase):
    def test_sample_covers_every_rule_kind(self) -> None:
        sample = SAMPLE.read_text(encoding="utf-8")
        kinds = {match["kind"] for match in result(self.session, "detect", {"text": sample})["matches"]}
        self.assertEqual(kinds, ALL_KINDS)

    def test_offsets_are_utf16_after_astral_characters(self) -> None:
        text = "🙂🙂 메일 user@example.org"
        [match] = result(self.session, "detect", {"text": text})["matches"]
        self.assertEqual(match["start"], utf16("🙂🙂 메일 "))
        self.assertEqual(js_slice(text, match["start"], match["end"]), "user@example.org")


class MaskTest(StoreCase, unittest.TestCase):
    def test_finance_detection_and_masking_use_the_same_policy(self) -> None:
        original = "NH 프라임한국 1000-0000-0000-0000\u00a0９입니다."
        self.assertEqual(result(self.session, "detect", {"text": original})["matches"], [])
        params = {"text": original, "korean_finance": True}
        matches = result(self.session, "detect", params)["matches"]
        self.assertEqual(matches, [{"start": 0, "end": len(original) - len("입니다."), "kind": "CARD"}])
        masked = result(self.session, "mask_text", params)
        self.assertEqual([span["kind"] for span in masked["spans"]], ["CARD"])
        self.assertTrue(masked["verified"])
        self.assertTrue(masked["text"].endswith("입니다."))

    def test_spans_carry_kind_and_ordinal_in_output_order(self) -> None:
        text = "🙂 user@example.org / 010-0000-0000 / user@example.org"
        masked = result(self.session, "mask_text", {"text": text})
        self.assertRegex(masked["keyset_id"], r"^[0-9a-f]{32}$")
        spans = masked["spans"]
        self.assertEqual(
            [(span["kind"], span["ordinal"]) for span in spans], [("EMAIL", 1), ("PHONE", 2), ("EMAIL", 1)]
        )
        for span in spans:
            token = js_slice(masked["text"], span["start"], span["end"])
            self.assertEqual(token, f"[[veilkit:{masked['keyset_id']}:{span['ordinal']}]]")

    def test_text_without_matches_writes_no_keyset(self) -> None:
        before = Path(self.store).read_bytes()
        masked = result(self.session, "mask_text", {"text": "가릴 값이 없는 문장"})
        self.assertEqual(masked, {"text": "가릴 값이 없는 문장", "keyset_id": None, "spans": [], "verified": None})
        self.assertEqual(Path(self.store).read_bytes(), before)
        result(self.session, "mask_text", {"text": "user@example.org"})
        self.assertNotEqual(Path(self.store).read_bytes(), before)

    def test_existing_tokens_from_other_keysets_are_not_counted(self) -> None:
        first = result(self.session, "mask_text", {"text": "user@example.org"})
        second = result(self.session, "mask_text", {"text": f"{first['text']} 010-0000-0000"})
        self.assertEqual([(span["kind"], span["ordinal"]) for span in second["spans"]], [("PHONE", 1)])
        self.assertTrue(second["text"].startswith(first["text"]))
        self.assertTrue(second["verified"])

    def test_digits_inside_existing_keyset_ids_are_never_masked(self) -> None:
        # A Luhn-valid card number inside the ID and an account keyword in front would both match on their own.
        token = "[[veilkit:4111111111111111abcdefabcdefabcd:1]]"
        for prefix in ("카드 ", "계좌 "):
            text = f"{prefix}{token}"
            self.assertEqual(result(self.session, "detect", {"text": text})["matches"], [])
            self.assertIsNone(result(self.session, "mask_text", {"text": text})["keyset_id"])
        masked = result(self.session, "mask_text", {"text": f"계좌 {token} 010-0000-0000"})
        self.assertIn(f"계좌 {token} [[veilkit:{masked['keyset_id']}:1]]", masked["text"])
        self.assertEqual([span["kind"] for span in masked["spans"]], ["PHONE"])
        self.assertTrue(masked["verified"])

    def test_keyword_distance_is_unchanged_by_shielding(self) -> None:
        token = "[[veilkit:0123456789abcdef0123456789abcdef:1]]"
        text = f"계좌 {token} 123-45-67890"
        expected = [match["kind"] for match in result(self.session, "detect", {"text": text})["matches"]]
        plain = text.replace(token, "x" * len(token))
        self.assertEqual(
            expected, [match["kind"] for match in result(self.session, "detect", {"text": plain})["matches"]]
        )


class DictionaryTest(StoreCase, unittest.TestCase):
    def test_adds_literal_matches_in_utf16_without_changing_rules_or_persisting_terms(self) -> None:
        text = "🙂 Project-Sapphire / user@example.org / project-sapphire"
        params = {"text": text, "dictionary": [" Project-Sapphire ", "", "Project-Sapphire", "example.org"]}
        before = Path(self.store).read_bytes()
        matches = result(self.session, "detect", params)["matches"]
        self.assertEqual(
            [(js_slice(text, match["start"], match["end"]), match["kind"]) for match in matches],
            [("Project-Sapphire", "DICTIONARY"), ("user@example.org", "EMAIL")],
        )
        self.assertEqual(Path(self.store).read_bytes(), before)
        masked = result(self.session, "mask_text", params)
        self.assertEqual([span["kind"] for span in masked["spans"]], ["DICTIONARY", "EMAIL"])
        self.assertTrue(masked["verified"])
        self.assertEqual(result(self.session, "restore_text", {"text": masked["text"]})["text"], text)
        without_dict = result(self.session, "detect", {"text": text})["matches"]
        self.assertEqual([match["kind"] for match in without_dict], ["EMAIL"])

    def test_dictionary_cannot_touch_existing_tokens_or_their_shield(self) -> None:
        first = result(self.session, "mask_text", {"text": "user@example.org"})
        params = {
            "text": f"{first['text']} Project-Sapphire",
            "dictionary": ["\ue000", "\ue000 Project-Sapphire", first["text"], "veilkit", "Project-Sapphire"],
        }
        matches = result(self.session, "detect", params)["matches"]
        self.assertEqual(
            [js_slice(params["text"], match["start"], match["end"]) for match in matches], ["Project-Sapphire"]
        )
        masked = result(self.session, "mask_text", params)
        self.assertTrue(masked["text"].startswith(first["text"]))
        self.assertTrue(masked["verified"])

    def test_dictionary_can_cover_the_bmp_private_use_area_and_keep_existing_tokens(self) -> None:
        first = result(self.session, "mask_text", {"text": "user@example.org"})
        bmp = "".join(chr(code) for code in range(0xE000, 0xF900))
        term = "Project-Sapphire"
        text = f"{first['text']} 🙂{term}"
        params = {"text": text, "dictionary": [bmp[start : start + 128] for start in range(0, len(bmp), 128)] + [term]}
        [match] = result(self.session, "detect", params)["matches"]
        self.assertEqual(js_slice(text, match["start"], match["end"]), term)
        masked = result(self.session, "mask_text", params)
        self.assertTrue(masked["text"].startswith(first["text"]))
        self.assertTrue(masked["verified"])
        restored = result(self.session, "restore_text", {"text": masked["text"]})
        self.assertEqual(restored["text"], f"user@example.org 🙂{term}")

    def test_refuses_dictionary_output_above_the_restore_character_limit_before_writing(self) -> None:
        text = "cat " * 180_000
        before = Path(self.store).read_bytes()
        reply = call(self.session, "mask_text", {"text": text, "dictionary": ["cat"]})
        self.assertEqual(reply["error"]["data"]["name"], "MASK_OUTPUT_TOO_LARGE")
        self.assertEqual(Path(self.store).read_bytes(), before)

    def test_matches_restore_wire_size_with_escapes_and_multi_digit_ordinals(self) -> None:
        terms = [f"term-{index}" for index in range(10)]
        text = '\x00\n\\"🙂 ' + " ".join([*terms, terms[-1]])
        params = {"text": text, "dictionary": terms}
        masked = result(self.session, "mask_text", params)["text"]
        escaped_size = len(json.dumps(masked, ensure_ascii=False).encode("utf-8")) - 2
        with mock.patch("veilkit_sidecar.methods.MAX_RESTORE_JSON_TEXT_BYTES", escaped_size):
            masked = result(self.session, "mask_text", params)["text"]
            self.assertEqual(result(self.session, "restore_text", {"text": masked})["text"], text)

        before = Path(self.store).read_bytes()
        with mock.patch("veilkit_sidecar.methods.MAX_RESTORE_JSON_TEXT_BYTES", escaped_size - 1):
            reply = call(self.session, "mask_text", params)
            self.assertEqual(reply["error"]["data"]["name"], "MASK_OUTPUT_TOO_LARGE")
        self.assertEqual(Path(self.store).read_bytes(), before)

    def test_rejects_invalid_dictionary_without_writing_or_echoing_terms(self) -> None:
        synthetic = "Project-Sapphire"
        cases = (None, synthetic, [1], [f"{synthetic}\n"], ["\ud800"], [synthetic * 10], [str(i) for i in range(101)])
        before = Path(self.store).read_bytes()
        for method in ("detect", "mask_text"):
            for dictionary in cases:
                with self.subTest(method=method, dictionary=dictionary):
                    reply = call(self.session, method, {"text": "user@example.org", "dictionary": dictionary})
                    self.assertEqual(
                        reply["error"],
                        {
                            "code": -32015,
                            "message": "The session dictionary is invalid.",
                            "data": {"name": "INVALID_DICTIONARY"},
                        },
                    )
        self.assertEqual(Path(self.store).read_bytes(), before)

    def test_missing_optional_dependency_is_reported_only_for_nonempty_dictionary(self) -> None:
        text = "user@example.org"
        before = Path(self.store).read_bytes()
        with mock.patch.dict(sys.modules, {"ahocorasick": None}):
            capabilities = result(self.session, "capabilities")
            self.assertFalse(capabilities["features"]["dictionary"])
            for method in ("detect", "mask_text"):
                reply = call(self.session, method, {"text": text, "dictionary": ["Project-Sapphire"]})
                self.assertEqual(reply["error"]["data"]["name"], "DICTIONARY_UNAVAILABLE")
            matches = result(self.session, "detect", {"text": text, "dictionary": [" "]})["matches"]
            self.assertEqual([match["kind"] for match in matches], ["EMAIL"])
        self.assertEqual(Path(self.store).read_bytes(), before)


class RestoreTest(StoreCase, unittest.TestCase):
    def mask(self, text: str) -> dict:
        return result(self.session, "mask_text", {"text": text})

    def restore(self, text: str) -> dict:
        return result(self.session, "restore_text", {"text": text})

    def test_round_trip_of_the_sample_is_exact(self) -> None:
        sample = SAMPLE.read_text(encoding="utf-8")
        restored = self.restore(self.mask(sample)["text"])
        self.assertEqual(restored["text"], sample)
        self.assertEqual((restored["unresolved"], restored["malformed"]), ([], []))

    def test_two_keysets_restore_with_exact_spans(self) -> None:
        first = self.mask("🙂 user@example.org")
        second = self.mask("전화 010-0000-0000")
        restored = self.restore(f"A {second['text']} / {first['text']} / {second['text']}")
        self.assertEqual(restored["text"], "A 전화 010-0000-0000 / 🙂 user@example.org / 전화 010-0000-0000")
        self.assertEqual([keyset["status"] for keyset in restored["keysets"]], ["found", "found"])
        values = [js_slice(restored["text"], span["start"], span["end"]) for span in restored["restored"]]
        self.assertEqual(values, ["010-0000-0000", "user@example.org", "010-0000-0000"])

    def test_reports_unknown_ordinal_missing_keyset_and_broken_tokens(self) -> None:
        masked = self.mask("user@example.org")
        keyset_id = masked["keyset_id"]
        missing_id = "0" * 32
        text = (
            f"{masked['text']} [[veilkit:{keyset_id}:9]] [[veilkit:{missing_id}:1]] "
            f"[veilkit:{keyset_id}:1]] [[VEILKIT:{keyset_id.upper()}:1]] [[veilkit:{keyset_id[:6]}…:1]]"
        )
        restored = self.restore(text)
        reasons = [(item["keyset_id"], item["ordinal"], item["reason"]) for item in restored["unresolved"]]
        self.assertEqual(reasons, [(keyset_id, 9, "ordinal_missing"), (missing_id, 1, "keyset_missing")])
        self.assertEqual(
            [keyset["status"] for keyset in restored["keysets"]],
            ["found", "missing"],
        )
        broken = [js_slice(restored["text"], item["start"], item["end"]) for item in restored["malformed"]]
        self.assertEqual(len(broken), 3)
        self.assertTrue(all(re.search("veilkit", value, re.IGNORECASE) for value in broken))
        for item in restored["unresolved"]:
            token = js_slice(restored["text"], item["start"], item["end"])
            self.assertEqual(token, f"[[veilkit:{item['keyset_id']}:{item['ordinal']}]]")

    def test_restore_does_not_write_keysets(self) -> None:
        masked = self.mask("user@example.org")
        before = Path(self.store).read_bytes()
        self.restore(masked["text"])
        self.assertEqual(Path(self.store).read_bytes(), before)

    def test_overlong_ordinals_are_reported_as_malformed(self) -> None:
        masked = self.mask("user@example.org")
        overlong = f"[[veilkit:{masked['keyset_id']}:{'9' * 400}]]"
        restored = self.restore(f"{masked['text']} {overlong}")
        self.assertEqual(restored["text"], f"user@example.org {overlong}")
        self.assertEqual(restored["unresolved"], [])
        self.assertEqual(len(restored["malformed"]), 1)

    def test_many_missing_keysets_restore_in_linear_time(self) -> None:
        # The quadratic version took about 30 s for 10,000 keysets and would take minutes here.
        text = " ".join(f"[[veilkit:{index:032x}:1]]" for index in range(20_000))
        started = time.perf_counter()
        restored = self.restore(text)
        self.assertLess(time.perf_counter() - started, 15)
        self.assertEqual(len(restored["unresolved"]), 20_000)
        self.assertEqual({keyset["status"] for keyset in restored["keysets"]}, {"missing"})

    def test_text_without_tokens_is_returned_unchanged(self) -> None:
        restored = self.restore("토큰 없는 문장")
        self.assertEqual(
            restored, {"text": "토큰 없는 문장", "keysets": [], "restored": [], "unresolved": [], "malformed": []}
        )


if __name__ == "__main__":
    unittest.main()
