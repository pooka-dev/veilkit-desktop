---
id: "261128_002_keyset-store"
date: "2026-11-28"
task: "키체인 키와 암호화 키셋 저장소"
epic: "2611-veilkit-desktop"
status: done
completed-at: "2026-11-30"
related-code: [src-tauri/src/keystore.rs, src-tauri/src/profile.rs, sidecar/src/veilkit_sidecar/methods.py]
spec: [docs/specs/flows/sidecar-lifecycle.md, docs/specs/pages/keyset-store.md]
adr: "0003"
review: passed (2026-11-28, rounds 2)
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

- [x] 격리한 실제 macOS 키체인 테스트에서 키를 생성하고 새 사이드카 인스턴스가 이전 키셋을 복원한다.
- [x] 저장소가 있는데 키체인 항목이 없으면 새 키를 만들지 않고 `KEY_MISSING`을 보여 준다.
- [x] 다른 키로 기존 저장소를 열면 `KEYSET_AUTH_FAILED`를 보여 주고 저장소 파일을 바꾸지 않는다.
- [x] 키는 명령줄 인자나 환경 변수로 전달되지 않는다.

## 체크포인트

- [x] CP-01 사이드카 `init`이 키 길이·경로를 검증하고 잘못된 키를 `KEYSET_AUTH_FAILED`로 구분한다
  - 근거: `sidecar/tests/test_store.py` 5개 통과 (`test_wrong_key_is_reported_and_store_is_left_unchanged`는 저장소 바이트 불변까지 확인, `test_rejects_invalid_keys_and_paths`, `test_unopenable_store_and_second_init`).
- [x] CP-02 키 결정 규칙(사용·생성·`KEY_MISSING`·`KEY_INVALID`)을 구현하고 키를 표준 입력으로만 전달한다
  - 근거: `src-tauri/src/keystore.rs` 테스트 4개 통과 (`missing_key_with_existing_store_is_not_replaced`, `found_key_must_be_32_bytes`, `empty_store_file_counts_as_new`, `ephemeral_keys_are_random_and_32_bytes`). `sidecar.rs`의 `Process::spawn`은 `env_clear()` 후 `PATH`만 설정하고 인자는 고정, 키는 `init` 요청 본문으로만 보낸다.
- [x] CP-03 저장소 화면이 경로, 키 위치, 오류 안내를 보여 준다
  - 근거: `app/src/features/store/store-view.tsx`, `text-flow.test.tsx` `shows the cause and a retry on the store screen` 통과 (`KEY_MISSING` 안내 후 다시 연결).
- [x] CP-04 사양과 ADR을 작성하고 독립 리뷰를 통과한다
  - 근거: ADR 0003, `docs/specs/flows/sidecar-lifecycle.md`, `docs/specs/pages/keyset-store.md`. 독립 리뷰 2회 (`## 예외 케이스`).
- [x] CP-05 실제 키체인으로 키를 생성하고 새 사이드카에서 복원한다
  - 근거: 수동 작업 CP-05에 별도 시험용 키체인 항목을 쓴 Rust 통합 테스트 1개 통과와 시험 항목 제거를 기록했다.

## 최종 사양

셸은 첫 실행 때 키체인에 키를 만들고 이후에도 같은 키로 암호화 키셋 저장소를 연다.

## 결정

키 보관과 실패 방침은 ADR 0003에 남아 있다.

## 예외 케이스

독립 리뷰(2026-11-28, 2회) 처리:

| 지적 | 처리 | 근거 |
| --- | --- | --- |
| [minor] `init` 직렬화 중 버퍼 재할당으로 base64 키 사본이 지워지지 않고 남음 | 수용. 최대 이스케이프 길이로 버퍼를 미리 잡아 재할당이 없게 했다 | `src-tauri/src/sidecar.rs` `init_line_is_written_without_reallocating` |
| [확인 필요] 같은 식별자의 두 앱이 동시에 첫 실행하면 키체인 키를 서로 덮어씀 | 이월. 단일 인스턴스 처리를 에픽 백로그에 남기고 사양의 알려진 한계에 적었다 | `docs/specs/flows/sidecar-lifecycle.md` |

## 검증

2026-11-28, 저장소 루트에서 실행:

| 명령 | 결과 |
| --- | --- |
| `uv run --project sidecar python -m unittest discover -s sidecar/tests` | 26개 통과 |
| `uvx ruff@0.15.1 check sidecar`, `format --check` | 통과 |
| `npm run check`, `npm --workspace app run build` | 통과 |
| `npm test` | 15개 통과 (화면 흐름 9개는 실제 사이드카 사용) |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` | 통과 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 14개 통과 |
| `VEILKIT_TEST_PROFILE=<임시> npm run dev` | 앱 시작 시 프로필(0700)·암호화 저장소(0600) 생성, 종료 후 사이드카 프로세스 없음 |

2026-11-30 재검증에서 파일 extras 포함 사이드카 37개, 화면 15개, Rust 14개가 통과했다. `npm run check`, 화면 빌드, Ruff, Rust 포맷과 Clippy도 통과했다. 이전 독립 리뷰 결과를 유지한다.

키체인 대화상자와 실제 앱 재실행 후 복원을 수동 작업에 이관했다 (CP-01, CP-04). [실제 창과 키체인 검증](../../manual-task/261128_008_visual-check.md)
