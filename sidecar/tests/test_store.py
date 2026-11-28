import base64
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from support import call, error_name, new_key, result

from veilkit_sidecar.methods import Session


class InitTest(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = TemporaryDirectory()
        self.store = str(Path(self.directory.name) / "keysets.sqlite3")

    def tearDown(self) -> None:
        self.directory.cleanup()

    def test_creates_then_reopens_an_encrypted_store(self) -> None:
        key = new_key()
        first = Session()
        opened = result(first, "init", {"key": key, "store": self.store})
        self.assertEqual((opened["created"], opened["encryption"]), (True, "AES-256-GCM"))
        masked = result(first, "mask_text", {"text": "user@example.org"})

        second = Session()
        self.assertFalse(result(second, "init", {"key": key, "store": self.store})["created"])
        restored = result(second, "restore_text", {"text": masked["text"]})
        self.assertEqual(restored["text"], "user@example.org")

    def test_wrong_key_is_reported_and_store_is_left_unchanged(self) -> None:
        session = Session()
        result(session, "init", {"key": new_key(), "store": self.store})
        result(session, "mask_text", {"text": "user@example.org"})
        before = Path(self.store).read_bytes()

        reply = call(Session(), "init", {"key": new_key(), "store": self.store})
        self.assertEqual(error_name(reply), "KEYSET_AUTH_FAILED")
        self.assertEqual(Path(self.store).read_bytes(), before)

    def test_rejects_invalid_keys_and_paths(self) -> None:
        short = base64.b64encode(b"x" * 16).decode()
        cases = [
            {"key": short, "store": self.store},
            {"key": "not base64!", "store": self.store},
            {"key": new_key(), "store": "relative/keysets.sqlite3"},
            {"key": new_key()},
        ]
        for params in cases:
            with self.subTest(params=sorted(params)):
                self.assertEqual(error_name(call(Session(), "init", params)), "INVALID_PARAMS")

    def test_unopenable_store_and_second_init(self) -> None:
        Path(self.store).write_bytes(b"not a sqlite database at all")
        self.assertEqual(
            error_name(call(Session(), "init", {"key": new_key(), "store": self.store})), "STORE_UNAVAILABLE"
        )

        fresh = str(Path(self.directory.name) / "fresh.sqlite3")
        session = Session()
        result(session, "init", {"key": new_key(), "store": fresh})
        self.assertEqual(error_name(call(session, "init", {"key": new_key(), "store": fresh})), "ALREADY_INITIALIZED")

    def test_capabilities_work_before_init(self) -> None:
        capabilities = result(Session(), "capabilities")
        self.assertFalse(capabilities["store_open"])
        self.assertTrue(capabilities["formats"]["text"])
        self.assertTrue(capabilities["features"]["encryption"])
        self.assertRegex(capabilities["veilkit"], r"^\d+\.\d+")


if __name__ == "__main__":
    unittest.main()
