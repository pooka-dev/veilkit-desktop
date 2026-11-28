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
  IPC_REJECTED: "앱이 요청을 전달하지 못했습니다.",
  INPUT_TOO_LARGE: "텍스트가 입력 한도를 넘습니다.",
  NOTHING_TO_MASK: "가릴 값을 찾지 못해 키셋을 만들지 않았습니다.",
  REQUEST_TOO_LARGE: "요청이 사이드카 입력 한도를 넘습니다.",
  INTERNAL: "사이드카에서 예상하지 못한 오류가 났습니다. 입력은 그대로 남아 있습니다.",
  NOT_IN_APP: "Veilkit 앱 창 밖에서 열렸습니다. npm run dev로 앱을 실행하세요.",
};

export function describeError(error: AppError): string {
  return MESSAGES[error.code] ?? `처리하지 못했습니다 (${error.code}).`;
}
