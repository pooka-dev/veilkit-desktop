import base64
import json
from pathlib import Path
from secrets import token_bytes
from tempfile import TemporaryDirectory
from typing import Any

from veilkit_sidecar.methods import Session
from veilkit_sidecar.server import handle_line

SAMPLE = Path(__file__).resolve().parents[2] / "app" / "src" / "samples" / "sample-ko.txt"


def new_key() -> str:
    return base64.b64encode(token_bytes(32)).decode()


def call(session: Session, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    request = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
    return json.loads(handle_line(session, json.dumps(request).encode()))


def result(session: Session, method: str, params: dict[str, Any] | None = None) -> Any:
    reply = call(session, method, params)
    assert "error" not in reply, reply
    return reply["result"]


def error_name(reply: dict[str, Any]) -> str:
    return reply["error"]["data"]["name"]


class StoreCase:
    """Mixin that opens a fresh encrypted store in a temporary directory."""

    def setUp(self) -> None:
        self.directory = TemporaryDirectory()
        self.store = str(Path(self.directory.name) / "keysets.sqlite3")
        self.key = new_key()
        self.session = Session()
        result(self.session, "init", {"key": self.key, "store": self.store})

    def tearDown(self) -> None:
        self.directory.cleanup()
