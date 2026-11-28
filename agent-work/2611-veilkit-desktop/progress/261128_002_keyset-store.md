---
id: "261128_002_keyset-store"
date: "2026-11-28"
task: "키체인 키와 암호화 키셋 저장소"
epic: "2611-veilkit-desktop"
status: progress
related-code: [src-tauri/src/keystore.rs, src-tauri/src/profile.rs, sidecar/src/veilkit_sidecar/methods.py]
spec: [docs/specs/flows/sidecar-lifecycle.md, docs/specs/pages/keyset-store.md]
adr: pending
review: pending
links: []
---

# 키체인 키와 암호화 키셋 저장소

## 목표

첫 실행에서 32바이트 키를 만들어 macOS 키체인에 보관하고, 앱 데이터 폴더에 AES-256-GCM SQLite 키셋 저장소를 연다. 키가 없거나 맞지 않을 때 원인을 알리고 데이터를 지우지 않는다.

## 범위

- 키 생성·조회, 저장소 경로 결정, 사이드카 `init` 핸드셰이크
- 키 분실, 키 불일치, 키체인 접근 실패 오류 코드와 화면 안내
- 디버그 빌드에서만 쓰는 임시 프로필과 임시 키 (테스트용)
- 제외: 키 백업·내보내기, 저장소 이전 UI

## Acceptance

- [ ] 첫 실행에서 키체인 항목과 암호화 저장소가 생기고, 재실행 후 이전 키셋으로 복원된다.
- [ ] 저장소가 있는데 키체인 항목이 없으면 새 키를 만들지 않고 `KEY_MISSING`을 보여 준다.
- [ ] 다른 키로 기존 저장소를 열면 `KEYSET_AUTH_FAILED`를 보여 주고 저장소 파일을 바꾸지 않는다.
- [ ] 키는 명령줄 인자나 환경 변수로 전달되지 않는다.

## 체크포인트

- [x] CP-01 사이드카 `init`이 키 길이·경로를 검증하고 잘못된 키를 `KEYSET_AUTH_FAILED`로 구분한다
  - 근거: `sidecar/tests/test_store.py` 5개 통과 (`test_wrong_key_is_reported_and_store_is_left_unchanged`는 저장소 바이트 불변까지 확인, `test_rejects_invalid_keys_and_paths`, `test_unopenable_store_and_second_init`).
- [x] CP-02 키 결정 규칙(사용·생성·`KEY_MISSING`·`KEY_INVALID`)을 구현하고 키를 표준 입력으로만 전달한다
  - 근거: `src-tauri/src/keystore.rs` 테스트 4개 통과 (`missing_key_with_existing_store_is_not_replaced`, `found_key_must_be_32_bytes`, `empty_store_file_counts_as_new`, `ephemeral_keys_are_random_and_32_bytes`). `sidecar.rs`의 `Process::spawn`은 `env_clear()` 후 `PATH`만 설정하고 인자는 고정, 키는 `init` 요청 본문으로만 보낸다.
- [x] CP-03 저장소 화면이 경로, 키 위치, 오류 안내를 보여 준다
  - 근거: `app/src/features/store/store-view.tsx`, `text-flow.test.tsx` `shows the cause and a retry on the store screen` 통과 (`KEY_MISSING` 안내 후 다시 연결).
- [ ] CP-04 사양과 ADR을 작성하고 독립 리뷰를 통과한다
- [ ] CP-05 실제 키체인 첫 실행과 재실행 복원을 사람이 확인한다 (agent-work/manual-task/261128_008_visual-check.md CP-01, CP-04)

## 예외 케이스

독립 리뷰 1회차(2026-11-28) 처리:

| 지적 | 처리 | 근거 |
| --- | --- | --- |
| [minor] `init` 직렬화 중 버퍼 재할당으로 base64 키 사본이 지워지지 않고 남음 | 수용. 최대 이스케이프 길이로 버퍼를 미리 잡아 재할당이 없게 했다 | `src-tauri/src/sidecar.rs` `init_line_is_written_without_reallocating` |
| [확인 필요] 같은 식별자의 두 앱이 동시에 첫 실행하면 키체인 키를 서로 덮어씀 | 이월. 단일 인스턴스 처리를 에픽 백로그에 남기고 사양의 알려진 한계에 적었다 | `docs/specs/flows/sidecar-lifecycle.md` |

## 재개 메모

- 2026-11-28 착수.
