"""Read one JSON-RPC 2.0 request per line and write one response per line."""

import json
import sys
from typing import Any, BinaryIO

from .errors import RpcError
from .methods import Session

MAX_LINE_BYTES = 32 * 1024 * 1024


def _response(request_id: object, *, result: Any = None, error: RpcError | None = None) -> bytes:
    body: dict[str, Any] = {"jsonrpc": "2.0", "id": request_id}
    if error is None:
        body["result"] = result
    else:
        body["error"] = error.payload()
    return json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode() + b"\n"


def handle_line(session: Session, line: bytes) -> bytes:
    try:
        request = json.loads(line)
    except (ValueError, RecursionError):
        return _response(None, error=RpcError("PARSE_ERROR"))
    if not isinstance(request, dict) or request.get("jsonrpc") != "2.0":
        return _response(None, error=RpcError("INVALID_REQUEST"))
    request_id = request.get("id")
    if type(request_id) not in (int, str):
        return _response(None, error=RpcError("INVALID_REQUEST"))
    method = request.get("method")
    params = request.get("params", {})
    if not isinstance(method, str) or not isinstance(params, dict):
        return _response(request_id, error=RpcError("INVALID_REQUEST"))
    try:
        return _response(request_id, result=session.dispatch(method, params))
    except RpcError as error:
        return _response(request_id, error=error)
    except Exception as error:
        # Exception text can quote input, so only the type reaches the log.
        print(f"veilkit-sidecar: {type(error).__name__} in {method}", file=sys.stderr)
        return _response(request_id, error=RpcError("INTERNAL"))


def serve(stdin: BinaryIO, stdout: BinaryIO) -> None:
    session = Session()
    while line := stdin.readline(MAX_LINE_BYTES + 1):
        if len(line) > MAX_LINE_BYTES:
            while line and not line.endswith(b"\n"):
                line = stdin.readline(MAX_LINE_BYTES)
            reply = _response(None, error=RpcError("REQUEST_TOO_LARGE"))
        elif not line.strip():
            continue
        else:
            reply = handle_line(session, line)
        stdout.write(reply)
        stdout.flush()
