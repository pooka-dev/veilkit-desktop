import type { AppError } from "./rpc";

const MESSAGES: Record<string, string> = {
  KEY_MISSING:
    "키셋 저장소는 있지만 키체인에 키가 없습니다. 키를 되찾기 전에는 이 저장소의 키셋을 복원할 수 없습니다. 앱은 저장소를 지우거나 새 키를 만들지 않습니다.",
  KEY_INVALID: "키체인 항목에 32바이트 키가 들어 있지 않습니다.",
  KEYCHAIN_UNAVAILABLE: "키체인을 읽거나 쓸 수 없습니다. 키체인 접근 요청을 허용했는지 확인하세요.",
  KEYSET_AUTH_FAILED: "이 키로는 키셋 저장소를 열 수 없습니다. 저장소 파일은 바꾸지 않았습니다.",
  STORE_UNAVAILABLE: "키셋 저장소 파일을 열 수 없습니다.",
  PROFILE_UNAVAILABLE: "앱 데이터 폴더를 준비하지 못했습니다.",
  SIDECAR_NOT_BUNDLED: "이 빌드에는 veilkit 런타임이 아직 포함되지 않았습니다. 개발 모드(npm run dev)로 실행하세요.",
  SIDECAR_START_FAILED: "veilkit 사이드카를 시작하지 못했습니다. uv sync --project sidecar를 실행했는지 확인하세요.",
  SIDECAR_EXITED: "veilkit 사이드카가 응답 전에 종료됐습니다. 다시 시도하면 새로 시작합니다.",
  SIDECAR_TIMEOUT: "veilkit 사이드카가 제시간에 응답하지 않았습니다. 다시 시도하면 새로 시작합니다.",
  SIDECAR_PROTOCOL: "veilkit 사이드카의 응답을 읽지 못해 다시 시작합니다. 다시 시도하세요.",
  MALFORMED_TEXT: "텍스트에 짝이 맞지 않는 문자(서로게이트)가 있어 처리할 수 없습니다.",
  INVALID_DICTIONARY: "사전 목록을 확인하세요. 한 줄에 최대 128자, 서로 다른 단어는 최대 100개입니다.",
  DICTIONARY_UNAVAILABLE: "이 설치 환경에는 사전에 필요한 구성 요소가 없습니다.",
  IPC_REJECTED: "앱이 요청을 전달하지 못했습니다.",
  INPUT_TOO_LARGE: "텍스트가 입력 한도를 넘습니다.",
  FILE_BUSY: "열려 있는 파일 작업이 끝난 뒤 다시 시도하세요.",
  FILE_DROP_SINGLE: "파일을 한 개씩 끌어놓으세요.",
  FILE_SELECTION_CHANGED: "선택한 파일이 바뀌었습니다. 파일을 다시 선택하세요.",
  FILE_FORMAT_UNSUPPORTED: "지원되는 형식의 파일을 선택하세요. 결과는 입력과 같은 형식으로 저장해야 합니다.",
  FILE_FORMAT_UNAVAILABLE: "이 설치 환경에는 파일 형식에 필요한 구성 요소가 없습니다.",
  FILE_UNAVAILABLE: "선택한 파일이나 저장 폴더에 접근할 수 없습니다. 선택한 위치를 확인하세요.",
  FILE_TOO_LARGE: "파일이 16 MiB를 넘거나 문서 압축을 푼 뒤의 크기 또는 항목 수가 한도를 넘습니다.",
  FILE_EXISTS: "같은 이름의 파일이 이미 있습니다. 새 이름으로 저장하세요.",
  FILE_INVALID: "파일을 열 수 없거나 지정한 처리 옵션이 올바르지 않습니다.",
  FILE_ROUND_TRIP_FAILED: "복원본이 입력과 바이트 단위로 달라 결과를 저장하지 않았습니다.",
  FILE_KEYSET_MISSING: "이 키셋 ID를 저장소에서 찾지 못했습니다.",
  FILE_HASH_MISMATCH: "파일 내용이 manifest에 기록된 결과와 다릅니다.",
  BULK_MANIFEST_INVALID: "Veilkit manifest를 찾지 못했거나 형식이 올바르지 않습니다.",
  BULK_MANIFEST_UNAUTHENTICATED: "이 키셋 저장소로 manifest를 확인할 수 없습니다. 초기 버전 manifest의 파일은 파일 작업대에서 개별 복원하세요.",
  BULK_MANIFEST_CHANGED: "직전에 저장한 manifest가 바뀌었거나 없어 재시도를 중지했습니다.",
  BULK_PATH_CONFLICT: "입력과 결과 폴더가 겹치거나 같은 이름의 경로가 있습니다. 다른 결과 폴더를 선택하세요.",
  BULK_TOO_MANY: "한 번에 처리할 수 있는 파일·폴더 수 또는 폴더 깊이를 넘었습니다.",
  BULK_RESTORE_NEEDS_FOLDER: "Veilkit manifest가 있는 폴더를 선택하세요.",
  BULK_ACTION_UNAVAILABLE: "현재 상태에서는 이 작업을 실행할 수 없습니다.",
  INVALID_PARAMS: "요청에 사용할 값을 확인하세요.",
  NOTHING_TO_MASK: "가릴 값을 찾지 못해 키셋을 만들지 않았습니다.",
  REQUEST_TOO_LARGE: "요청이 사이드카 입력 한도를 넘습니다.",
  INTERNAL: "사이드카에서 예상하지 못한 오류가 났습니다. 입력은 그대로 남아 있습니다.",
  NOT_IN_APP: "Veilkit 앱 창 밖에서 열렸습니다. npm run dev로 앱을 실행하세요.",
};

export function describeError(error: AppError): string {
  return MESSAGES[error.code] ?? `처리하지 못했습니다 (${error.code}).`;
}
