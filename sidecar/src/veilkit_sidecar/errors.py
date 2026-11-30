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
    "FILE_FORMAT_UNSUPPORTED": (-32006, "The requested file format is unsupported."),
    "FILE_FORMAT_UNAVAILABLE": (-32007, "The file format dependencies are unavailable."),
    "FILE_UNAVAILABLE": (-32008, "The input or output file is unavailable."),
    "FILE_TOO_LARGE": (-32009, "The file exceeds size limits."),
    "FILE_EXISTS": (-32010, "The output already exists."),
    "FILE_INVALID": (-32011, "The document or its options are invalid."),
    "FILE_ROUND_TRIP_FAILED": (-32012, "The document could not be restored exactly."),
    "FILE_KEYSET_MISSING": (-32013, "The keyset for this document could not be found."),
    "FILE_HASH_MISMATCH": (-32014, "The file does not match its recorded checksum."),
    "INVALID_DICTIONARY": (-32015, "The session dictionary is invalid."),
    "DICTIONARY_UNAVAILABLE": (-32016, "The session dictionary dependency is unavailable."),
    "OCR_UNAVAILABLE": (-32018, "Local OCR is unavailable."),
    "OCR_FAILED": (-32019, "Local OCR could not read this page."),
    "REVIEW_REQUIRED": (-32020, "Review every page and approve a masking region."),
    "REVIEW_SOURCE_CHANGED": (-32021, "The source changed after it was reviewed."),
    "PAYLOAD_EXPIRED": (-32023, "The AI draft is no longer available."),
    "MEDIA_TOO_LARGE": (-32022, "The document exceeds page or raster limits."),
    "MASK_OUTPUT_TOO_LARGE": (-32017, "The masked text exceeds the restore limit."),
}


class RpcError(Exception):
    def __init__(self, name: str) -> None:
        super().__init__(name)
        self.name = name
        self.code, self.message = _CATALOG[name]

    def payload(self) -> dict[str, object]:
        return {"code": self.code, "message": self.message, "data": {"name": self.name}}
