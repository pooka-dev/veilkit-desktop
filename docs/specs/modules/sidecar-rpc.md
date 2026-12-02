---
entity: module
name: "sidecar-rpc"
code: [sidecar/src/veilkit_sidecar/, src-tauri/src/commands.rs, src-tauri/src/sidecar.rs, src-tauri/src/files.rs, app/src/lib/rpc.ts]
updated: "2026-11-30"
refs: "261128_001_scaffold, 261128_003_text-mask, 261128_004_text-restore, 261128_005_file-workbench, 261128_006_bulk, 261130_004_session-dictionary"
---

# 사이드카 JSON-RPC 계약

Python 사이드카는 veilkit 공개 API로 탐지·가리기·복원을 실행하고, 표준 입출력의 줄 단위 JSON-RPC 2.0으로 결과를 돌려준다. 화면은 Rust 셸의 `rpc` 명령을 거쳐서만 호출한다.

## 공개 계약

모든 위치(`start`, `end`)는 UTF-16 코드 단위 오프셋이다. `detect`는 입력 문자열, `mask_text`와 `restore_text`는 각 결과 문자열을 기준으로 한다.

토큰은 veilkit 출력 형식 `[[veilkit:<32자리 소문자 hex>:<서수>]]`이다. 이 앱은 서수가 9자리 이하인 토큰만 토큰으로 인식한다.

| 진입점 | 입력 또는 전제 조건 | 결과 | 오류 |
| --- | --- | --- | --- |
| `init` (셸 전용) | `key`: 32바이트 base64, `store`: 절대 경로. 세션당 한 번 | `{store, created, encryption: "AES-256-GCM"}`. 파일이 없거나 비어 있으면 새 암호화 저장소를 만든다. | `INVALID_PARAMS`, `ALREADY_INITIALIZED`, `KEYSET_AUTH_FAILED`, `STORE_UNAVAILABLE` |
| `capabilities` | 없음. `init` 전에도 호출 가능 | veilkit·Python 버전, `store_open`, `limits.text_chars`, `limits.file_bytes`, 형식별·기능별 설치 여부 | `INVALID_PARAMS` |
| `detect` | `text`, 선택 `dictionary`·`korean_finance` | `matches: [{start, end, kind}]` 오름차순, 겹치지 않음. 입력에 이미 있는 토큰 안은 탐지하지 않는다. 키셋을 쓰지 않는다. | `INVALID_PARAMS`, `INPUT_TOO_LARGE`, `INVALID_DICTIONARY`, `DICTIONARY_UNAVAILABLE` |
| `mask_text` | `text`, 선택 `dictionary`·`korean_finance`, `init` 완료 | `{text, keyset_id, verified, spans: [{start, end, ordinal, kind}]}`. 입력에 이미 있는 토큰은 그대로 두고 그 밖의 탐지값만 새 키셋으로 가린다. `verified`는 이번 키셋만 복원했을 때 입력과 같은지다. 탐지 0건이면 `keyset_id: null`, `verified: null`이고 키셋을 쓰지 않는다. | `NOT_INITIALIZED`, `INVALID_PARAMS`, `INPUT_TOO_LARGE`, `INVALID_DICTIONARY`, `DICTIONARY_UNAVAILABLE`, `MASK_OUTPUT_TOO_LARGE`, `INTERNAL` |
| `restore_text` | `text`, `init` 완료 | `{text, keysets, restored, unresolved, malformed}` (아래). 모든 키셋을 한 번에 복원하며 키셋을 읽기만 한다. | `NOT_INITIALIZED`, `INVALID_PARAMS`, `INPUT_TOO_LARGE`, `INTERNAL` |

선택 필드 `dictionary`는 요청에만 적용하는 문자열 배열이다. 항목 앞뒤 공백을 제거하고 빈 항목과 중복을 제외한다. CR·LF·짝이 맞지 않는 서로게이트, 128 유니코드 코드 포인트 초과, 서로 다른 항목 100개 초과 또는 잘못된 배열 형태는 `INVALID_DICTIONARY`로 거부한다. 대소문자를 구분해 문자열 일부에서도 리터럴을 찾는다. 탐지 유형은 `DICTIONARY`이며 다른 규칙과 겹칠 때는 veilkit의 유형 우선순위와 범위 병합을 따른다. `capabilities.features.dictionary`가 `false`인 환경에서 비어 있지 않은 사전은 `DICTIONARY_UNAVAILABLE`로 실패한다. 생략하거나 빈 목록을 보내면 일반 규칙만 적용한다. 사이드카에는 사전 목록을 저장하지 않으며, 가린 값의 복원에는 사전이 필요 없다.

`restore_text` 결과:

| 필드 | 내용 |
| --- | --- |
| `keysets` | 입력에 처음 나온 순서대로 `{id, status}`. `status`는 `found`, `missing`(저장소에 없음), `unreadable`(인증 실패) |
| `restored` | 복원한 값의 위치와 `keyset_id`, `ordinal`. 텍스트 순서 |
| `unresolved` | 그대로 남은 올바른 형식의 토큰. `reason`은 `ordinal_missing`, `keyset_missing`, `keyset_unreadable` |
| `malformed` | `veilkit:`이 들어 있지만 복원할 수 없는 형식의 문자열 (괄호 누락, 대문자, 잘린 ID, 10자리 이상 서수 등). 최대 500개 |

셸 `rpc` 명령 (`src-tauri/src/commands.rs`):

| 조건 | 결과 |
| --- | --- |
| `method`가 `capabilities`, `detect`, `mask_text`, `restore_text`가 아님 | `METHOD_NOT_ALLOWED` |
| `params`가 객체가 아님 | `INVALID_PARAMS` |
| 직렬화한 요청이 30 MiB 초과 | `REQUEST_TOO_LARGE` (사이드카로 보내지 않음) |
| 사이드카 응답 오류 | 사이드카 오류의 `data.name`을 `code`로 그대로 전달 |
| 사이드카 응답 줄을 해석할 수 없음 | 기다리던 모든 호출에 `SIDECAR_PROTOCOL`. 다음 호출에서 프로세스를 바꾼다 |

화면 전송 계층(`app/src/lib/rpc.ts`)은 짝이 맞지 않는 UTF-16 서로게이트가 든 문자열을 보내지 않고 `MALFORMED_TEXT`로 실패한다. 셸의 JSON 파서가 그런 문자열을 거부하기 때문이다.

## 내부 파일 메서드

Python 사이드카는 `init` 이후 아래 요청을 처리한다. Rust 셸의 파일 전용 명령이 네이티브 창 또는 끌어놓기에서 입력 경로를 받고, 네이티브 저장 창에서 출력 경로를 받는다. 화면의 `rpc` 허용 목록은 네 메서드를 유지한다.

| 메서드 | 매개변수 | 결과 |
| --- | --- | --- |
| `mask_file` | `input`, `output`, `options` | `{format, keyset_id, verified, sha256}`. CSV·Markdown은 복원 바이트가 일치할 때만 `verified: true`로 저장한다. Office는 어댑터 복원이 성공하면 저장하고 `verified: null`을 돌려준다. `sha256`은 가린 바이트의 소문자 16진수 64자리 해시다. |
| `restore_file` | `input`, `output`, `options`, `keyset_id`, 선택 `expected_sha256` | `{format, keyset_id}`. 키셋 ID는 소문자 16진수 32자리다. 해시를 지정하면 복원에 사용할 바이트로 비교하고 불일치 시 `FILE_HASH_MISMATCH`로 종료한다. |

두 메서드는 선택 필드 `identity: {input: [device, inode], output_parent: [device, inode]}`를 받는다. macOS 셸은 항상 이 필드를 보낸다. 사이드카는 연 파일과 폴더를 비교해 불일치하면 `FILE_UNAVAILABLE`로 종료한다.

- 같은 형식의 절대 경로를 받는다. 지원 확장자는 `.docx`, `.hwpx`, `.xlsx`, `.csv`, `.md`, `.markdown`이다. 입력은 일반 파일이어야 하며 심볼릭 링크는 열지 않는다. 16 MiB 파일 한도와 Office ZIP 한도 (2,048개 항목 또는 압축 해제 크기 합계 64 MiB)를 입력에 적용한다. 가린 결과도 바로 복원할 수 있도록 같은 한도를 검사한다.
- CSV 가리기는 `header`, `columns`, `mode`를, XLSX 가리기는 `sheet`, `rows`, `columns`, `header_rows`, `mode`, `engine`, `korean_finance`를 받는다. XLSX의 확장 금융 탐지는 `pii` 모드에서만 적용한다. 구간은 1부터 시작하는 포함 범위를 `[시작, 끝]`으로 보낸다. 복원에는 CSV `header` 또는 XLSX `engine` 값을 가리기 때와 맞춰 전달한다. 기본 동작에는 `{}`를 보낸다.
- 결과는 출력 폴더의 임시 파일에 쓴 뒤 하드 링크로 공개한다. 기존 파일이나 링크가 있으면 `FILE_EXISTS`로 실패한다. 하드 링크를 지원하지 않는 폴더에는 `FILE_UNAVAILABLE`을 반환한다.
- 필수 라이브러리가 없으면 `FILE_FORMAT_UNAVAILABLE`, 지원 확장자나 형식이 맞지 않으면 `FILE_FORMAT_UNSUPPORTED`를 반환한다. 한도 초과는 `FILE_TOO_LARGE`, 파싱 거부는 `FILE_INVALID`, 바이트 왕복 불일치는 `FILE_ROUND_TRIP_FAILED`, 키셋 ID가 저장소에 없으면 `FILE_KEYSET_MISSING`이다.
- CSV 어댑터는 줄바꿈을 CRLF로 통일하고 불필요한 따옴표를 제거할 수 있다. 원본 바이트가 바뀌는 경우 가린 파일은 공개하지 않는다.
- 출력 저장에 실패하면 veilkit이 먼저 저장한 키셋이 남을 수 있다. 입력 파일과 키셋 ID의 짝은 호출자가 유지한다. [파일 작업대](../pages/file-workbench.md)

## 흐름

1. 셸은 요청 번호를 붙인 한 줄을 쓰기 전용 스레드의 대기열에 넣는다. 읽기 스레드가 응답 번호로 기다리는 호출에 결과를 돌려준다.
2. 사이드카는 요청을 받은 순서대로 하나씩 처리한다.
3. `detect`·`mask_text`는 선택 불리언 `korean_finance`가 참일 때 한국 금융정보 확장 탐지를 적용한다. 먼저 입력의 올바른 토큰을 코드 포인트 수가 같은 사용자 영역 문자로 바꾼다. 원문과 사전에 없는 기본 평면 문자를 우선 사용하고 보조 평면까지 찾는다. 기존 토큰 안팎이 이어져 탐지되는 것을 막고 키워드 거리와 위치를 유지한다.
4. `mask_text`는 바꾼 텍스트에서 `detect_pii`로 위치와 종류를 얻는다. 탐지 범위와 토큰의 서수로 계산한 출력이 복원 요청 한도 안에 있으면 `pseudonymize`를 호출하고 표식을 원래 토큰으로 되돌린다. 요청에 사전 단어가 있으면 같은 `DictionaryMatcher`를 두 함수에 쓴다. 출력 토큰과 탐지 종류를 순서대로 짝지은 뒤 `restore(출력, 새 keyset_id)`로 입력과 비교해 `verified`를 정한다.
5. `restore_text`는 키셋마다 필요한 서수의 토큰만 이어 붙인 짧은 텍스트로 `restore_with_spans`를 호출해 원문을 얻는다. 그 뒤 입력을 한 번 훑으며 토큰을 바꾼다. 복원한 값 안의 토큰 모양 문자열은 다시 복원하지 않는다. 이는 veilkit `restore`의 한 번 처리 의미와 같다.

## 규칙 · 불변조건

- 오류 응답은 `{code, message, data: {name}}`이며 `message`는 고정 영문이다. 입력 텍스트를 인용하지 않는다.
- 예상하지 못한 예외는 `INTERNAL`로 응답하고, 표준 오류에는 예외 종류 이름만 쓴다.
- 표준 출력은 프로토콜 전용이다. veilkit을 import하기 전에 표준 출력을 표준 오류로 돌려, import 중 출력도 프로토콜에 섞이지 않는다.
- 텍스트 한도는 8 MiB 코드 포인트(`8 × 1024 × 1024`)이고, 한 줄 요청 한도는 32 MiB다.
- `mask_text`의 예상 출력이 `restore_text`의 텍스트 한도 또는 셸의 직렬화한 복원 요청 한도(30 MiB)를 넘으면 `MASK_OUTPUT_TOO_LARGE`를 반환하고 키셋을 쓰지 않는다. 요청 바이트 수는 JSON 이스케이프와 가장 긴 요청 ID를 포함해 계산한다.
- 알 수 없는 매개변수가 있으면 `INVALID_PARAMS`로 거부한다.
- 이미 있는 토큰은 `mask_text`가 바꾸지 않는다.
- `restore_text`는 토큰 수와 키셋 수에 비례하는 시간 안에 끝난다. 키셋마다 저장소를 한 번 읽는다.

## 예외 케이스

| 조건 | 동작 | 근거 |
| --- | --- | --- |
| 이모지 같은 보조 평면 문자가 앞에 있음 | 위치를 UTF-16으로 변환해 화면 강조가 맞다 | `sidecar/tests/test_text.py` `test_offsets_are_utf16_after_astral_characters`, `app/src/features/text/text-flow.test.tsx` |
| 기존 토큰과 사전 단어가 섞임 | 토큰과 토큰을 가리는 표식은 사전 탐지에 걸리지 않는다 | `test_dictionary_cannot_touch_existing_tokens_or_their_shield` |
| 기본 평면의 사용자 영역 문자 전체가 사전에 있음 | 보조 평면의 표식을 사용한다. 원문과 사전에 빈 사용자 영역 문자가 전혀 없으면 `INVALID_PARAMS`로 실패한다 | `test_dictionary_can_cover_the_bmp_private_use_area_and_keep_existing_tokens` |
| 새 토큰이 많이 생기거나 남는 문자가 JSON에서 길어짐 | 복원 요청 한도를 넘기는 가리기는 키셋을 쓰기 전에 고정 오류로 끝난다 | `test_refuses_dictionary_output_above_the_restore_character_limit_before_writing`, `test_matches_restore_wire_size_with_escapes_and_multi_digit_ordinals` |
| 잘못된 사전 또는 선택 의존성 누락 | 고정 오류를 반환하고 저장소에 쓰지 않는다 | `test_rejects_invalid_dictionary_without_writing_or_echoing_terms`, `test_missing_optional_dependency_is_reported_only_for_nonempty_dictionary` |
| 이미 가린 텍스트를 다시 가림 | 기존 토큰은 글자 그대로 두고 새 탐지값만 번호를 매긴다. 기존 키셋 ID 안의 숫자(카드 번호 모양, `계좌` 키워드 뒤)도 탐지하지 않는다. `verified`는 `true`다 | `test_existing_tokens_from_other_keysets_are_not_counted`, `test_digits_inside_existing_keyset_ids_are_never_masked`, `test_keyword_distance_is_unchanged_by_shielding` |
| 두 키셋의 토큰이 섞임 | 모두 복원하고 각 값 위치를 정확히 돌려준다 | `test_two_keysets_restore_with_exact_spans` |
| 키셋에 없는 번호, 저장소에 없는 키셋 | 토큰을 그대로 두고 `unresolved`에 이유와 함께 넣는다 | `test_reports_unknown_ordinal_missing_keyset_and_broken_tokens` |
| 10자리 이상 서수 | 토큰으로 보지 않고 `malformed`로 알린다 | `test_overlong_ordinals_are_reported_as_malformed` |
| 저장소에 없는 키셋 2만 개 | 선형 시간에 모두 `missing`으로 보고한다 (2026-11-28 1.7초. 이전 제곱 시간 구현은 1만 개에 약 30초) | `test_many_missing_keysets_restore_in_linear_time` |
| 다른 키로 기존 저장소를 엶 | `KEYSET_AUTH_FAILED`, 저장소 파일 바이트가 바뀌지 않는다 | `test_wrong_key_is_reported_and_store_is_left_unchanged` |
| 32 MiB 넘는 한 줄 | 줄 끝까지 버리고 `id: null`의 `REQUEST_TOO_LARGE`를 돌려준 뒤 다음 줄을 처리한다 | `test_oversized_line_is_drained_and_rejected` |
| 사이드카가 입력을 읽지 않는 동안 큰 요청이 쌓임 | 타임아웃 뒤 프로세스 락이 풀리고 두 호출 모두 끝난다 | `src-tauri/src/sidecar.rs` `timeout_recovers_while_a_large_request_is_blocked_on_the_pipe` |

## 미디어 검토 요청

셸의 `preview_media` 명령은 네이티브에서 고른 PNG·PDF 선택 ID와 0부터 시작하는 페이지 번호를 받는다. 내부 사이드카 요청에만 승인된 경로와 파일의 장치·inode를 포함한다. 응답은 JPEG 미리보기, 페이지 수, 원본 SHA-256, OCR 상태, 종류와 0~10,000 단위 좌표를 담는다. OCR이 읽은 문자열은 응답에 포함되지 않는다.

`mask_file`의 PNG·PDF 옵션은 `source_digest`, `reviewed_pages`, 페이지와 좌표를 담은 `regions`다. SHA-256과 페이지 집합, 가릴 영역을 대조하고 저장하기 전 실제 복원으로 원본 바이트 일치를 확인한다. 범용 화면 RPC로부터 이 요청들은 차단된다. [미디어 검토 화면](../pages/media-review.md)

## 알려진 한계

veilkit 공개 API의 공백 때문에 생긴 한계다. veilkit에 피드백할 후보로 남긴다.

1. `pseudonymize` 결과에 치환 구간과 종류가 없다. 사이드카가 `detect_pii`를 한 번 더 실행하고 veilkit 토큰 형식에 의존해 짝짓는다.
2. 토큰 형식이 공개 계약인지 veilkit 문서에 없다. 기존 토큰 보호, 복원 시 키셋 자동 인식, 원문 조회용 짧은 텍스트가 이 형식에 의존한다.
3. 기존 토큰을 탐지에서 제외하는 옵션이 veilkit에 없어 사이드카가 표식 문자로 우회한다.
4. 키셋 목록·삭제 API가 없어 앱이 특정 키셋을 파기할 수 없다.
5. 이 사이드카에는 저장 없이 파일을 미리 보는 메서드가 없다. 텍스트는 `detect`로 미리 본다.
6. 키셋 하나를 여러 호출이 함께 쓸 수 없다. 벌크에서 같은 값이 파일마다 다른 토큰이 된다.
7. 사이드카는 요청을 하나씩 처리하므로 긴 작업이 탐지 요청을 기다리게 할 수 있다.

## 의존

- veilkit `[dictionary,encryption]` (`pyahocorasick`, `cryptography`)는 `sidecar/uv.lock`에 고정한 GitHub 릴리스 휠을 쓴다. Apple Silicon macOS의 `files` 옵션은 같은 릴리스의 CSV·Markdown용 네이티브 휠을 설치한다. [ADR 0012](../../adr/0012-veilkit-release-wheel.md)
- Python 3.12, `-I -X utf8` 실행

## 근거

- 사이드카: `sidecar/tests/test_protocol.py`, `test_store.py`, `test_text.py` (33개)
- 셸: `src-tauri/src/sidecar.rs`, `commands.rs`의 테스트 (실제 사이드카와 셸 스크립트 대역 사용)
- 화면: `app/src/features/text/text-flow.test.tsx` (실제 사이드카 사용)
- 재가리기 무작위 검증: 2026-11-28 `계좌 123-45-67890`을 가린 결과에 전화번호를 덧붙여 다시 가리고 복원하기를 500회 반복, 실패 0회


## AI용 미디어 요청

`prepare_payload`, `restore_payload`, `export_payload_image`는 Rust의 전용 명령을 사용한다. 일반 `rpc` 중계의 허용 목록에는 들어가지 않는다. 추출과 이미지 저장에서 화면은 네이티브 파일 선택 ID만 전달한다. 셸이 승인한 파일 경로와 식별자 또는 Windows 파일 핸들에서 읽은 바이트를 사이드카에 전달한다.

- `prepare_payload`는 활성 파일, 요청 범위 사전, 표시 내용 전용 OCR 옵션과 선택 불리언 `korean_finance`를 받아 새 초안 ID, 가명화 텍스트, 페이지별 추출 상태, 모드 추천과 서로 다른 치환값 개수를 반환한다. 원문 매핑은 프로세스 메모리에만 보관한다.
- `restore_payload`는 초안 ID와 응답 텍스트를 받아 복원된 텍스트와 정확히 치환한 토큰의 개수를 반환한다. 현재 초안 ID가 일치하지 않으면 `PAYLOAD_EXPIRED`다.
- `export_payload_image`는 확인한 페이지 번호, 원본 SHA-256, 정규화한 사각형 배열을 받는다. 결과 JPEG는 Rust가 네이티브 저장 창의 새 파일에 기록한다. 화면에는 저장한 이름만 반환한다.
