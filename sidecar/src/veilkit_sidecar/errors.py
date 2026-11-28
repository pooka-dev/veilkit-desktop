"""Error codes the sidecar returns. Messages are fixed and never include input."""

_CATALOG = {
    "PARSE_ERROR": (-32700, "The request is not valid JSON."),
    "INVALID_REQUEST": (-32600, "The request is not a valid JSON-RPC 2.0 call."),
    "METHOD_NOT_FOUND": (-32601, "The sidecar does not provide this method."),
    "INVALID_PARAMS": (-32602, "The request parameters are invalid."),
    "INTERNAL": (-32603, "The sidecar failed unexpectedly."),
    "REQUEST_TOO_LARGE": (-32000, "The request exceeds the sidecar line limit."),
    "NOT_INITIALIZED": (-32001, "Open the keyset store before using this method."),
    "ALREADY_INITIALIZED": (-32002, "The keyset store is already open."),
    "KEYSET_AUTH_FAILED": (-32003, "The keyset store cannot be opened with this key."),
    "STORE_UNAVAILABLE": (-32004, "The keyset store cannot be opened."),
    "INPUT_TOO_LARGE": (-32005, "The text exceeds the input limit."),
}


class RpcError(Exception):
    def __init__(self, name: str) -> None:
        super().__init__(name)
        self.name = name
        self.code, self.message = _CATALOG[name]

    def payload(self) -> dict[str, object]:
        return {"code": self.code, "message": self.message, "data": {"name": self.name}}
