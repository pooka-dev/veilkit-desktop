import io
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from support import call, error_name, new_key

from veilkit_sidecar import server
from veilkit_sidecar.methods import Session


def raw(line: bytes) -> dict:
    return json.loads(server.handle_line(Session(), line))


class ProtocolTest(unittest.TestCase):
    def test_rejects_invalid_json_and_shapes_with_fixed_codes(self) -> None:
        self.assertEqual(error_name(raw(b"{not json")), "PARSE_ERROR")
        self.assertEqual(error_name(raw(b"\xff\xfe")), "PARSE_ERROR")
        self.assertEqual(error_name(raw(b"[]")), "INVALID_REQUEST")
        self.assertEqual(error_name(raw(b'{"jsonrpc":"2.0","method":"detect"}')), "INVALID_REQUEST")
        self.assertEqual(error_name(raw(b'{"jsonrpc":"2.0","id":true,"method":"detect"}')), "INVALID_REQUEST")
        reply = raw(b'{"jsonrpc":"2.0","id":7,"method":"detect","params":[]}')
        self.assertEqual((reply["id"], error_name(reply)), (7, "INVALID_REQUEST"))

    def test_unknown_method_and_unexpected_params(self) -> None:
        session = Session()
        self.assertEqual(error_name(call(session, "drop_store")), "METHOD_NOT_FOUND")
        self.assertEqual(error_name(call(session, "detect", {"text": "a", "extra": 1})), "INVALID_PARAMS")
        self.assertEqual(error_name(call(session, "detect", {"text": 3})), "INVALID_PARAMS")

    def test_store_methods_require_init(self) -> None:
        session = Session()
        for method in ("mask_text", "restore_text"):
            self.assertEqual(error_name(call(session, method, {"text": "user@example.org"})), "NOT_INITIALIZED")

    def test_errors_never_echo_input(self) -> None:
        secret = "user@example.org"
        replies = [
            raw(b'{"jsonrpc":"2.0","id":1,"method":"user@example.org"}'),
            call(Session(), "mask_text", {"text": secret}),
            call(Session(), "detect", {"text": secret, "note": secret}),
        ]
        for reply in replies:
            self.assertNotIn(secret, json.dumps(reply["error"]))

    def test_unexpected_exception_is_reported_without_details(self) -> None:
        stderr = io.StringIO()
        with (
            mock.patch("veilkit_sidecar.methods.detect_pii", side_effect=KeyError("user@example.org")),
            mock.patch("sys.stderr", stderr),
        ):
            reply = call(Session(), "detect", {"text": "x"})
        self.assertEqual(error_name(reply), "INTERNAL")
        self.assertNotIn("user@example.org", stderr.getvalue())

    def test_oversized_line_is_drained_and_rejected(self) -> None:
        line = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "detect", "params": {"text": "x" * 200}})
        follow = json.dumps({"jsonrpc": "2.0", "id": 2, "method": "detect", "params": {"text": "x"}})
        stdout = io.BytesIO()
        self.assertLess(len(follow), 96)
        with mock.patch.object(server, "MAX_LINE_BYTES", 96):
            server.serve(io.BytesIO(f"{line}\n{follow}\n".encode()), stdout)
        first, second = (json.loads(reply) for reply in stdout.getvalue().splitlines())
        self.assertEqual((first["id"], error_name(first)), (None, "REQUEST_TOO_LARGE"))
        self.assertEqual(second["result"], {"matches": []})


class StdioTest(unittest.TestCase):
    def test_module_serves_requests_over_stdio_only(self) -> None:
        with TemporaryDirectory() as directory:
            store = str(Path(directory) / "keysets.sqlite3")
            requests = [
                {"jsonrpc": "2.0", "id": 1, "method": "init", "params": {"key": new_key(), "store": store}},
                {"jsonrpc": "2.0", "id": 2, "method": "mask_text", "params": {"text": "메일 user@example.org"}},
            ]
            stdin = "".join(json.dumps(request) + "\n" for request in requests)
            env = {key: value for key, value in os.environ.items() if key in ("PATH", "HOME", "TMPDIR")}
            completed = subprocess.run(
                [sys.executable, "-I", "-X", "utf8", "-m", "veilkit_sidecar"],
                input=stdin.encode(),
                capture_output=True,
                env=env,
                cwd=directory,
                timeout=60,
                check=True,
            )
        replies = [json.loads(line) for line in completed.stdout.splitlines()]
        self.assertEqual([reply["id"] for reply in replies], [1, 2])
        self.assertTrue(replies[0]["result"]["created"])
        self.assertRegex(replies[1]["result"]["text"], r"^메일 \[\[veilkit:[0-9a-f]{32}:1\]\]$")
        self.assertNotIn(b"user@example.org", completed.stderr)


if __name__ == "__main__":
    unittest.main()
