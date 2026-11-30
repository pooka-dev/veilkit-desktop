---
id: "261128_004_text-restore"
date: "2026-11-28"
task: "텍스트 복원 화면"
epic: "2611-veilkit-desktop"
status: done
completed-at: "2026-11-30"
related-code: [app/src/features/text/, sidecar/src/veilkit_sidecar/methods.py, sidecar/src/veilkit_sidecar/tokens.py]
spec: [docs/specs/pages/text-workbench.md, docs/specs/modules/sidecar-rpc.md]
adr: "none: 화면 동작은 사양에 기록, IPC 결정은 0002"
review: passed (2026-11-28, rounds 2)
links: []
---

# 텍스트 복원 화면

## 목표

LLM 답변처럼 토큰이 섞인 텍스트를 붙여넣으면 키셋을 자동으로 찾아 복원하고, 복원하지 못한 토큰과 형식이 깨진 토큰을 알려 준다.

## 범위

- 토큰에서 키셋 ID 자동 인식, 여러 키셋이 섞인 텍스트 복원
- 복원 구간 강조, 키셋에 없는 번호·저장소에 없는 키셋·깨진 토큰 경고
- 가리기 결과를 복원 화면으로 보내기, 복원 결과 복사
- 제외: `ProsePolisher` 문법 보정 (백로그)

## Acceptance

- [x] 가린 결과를 복원 화면으로 보내면 원문과 같은 텍스트가 나오고 복원 구간이 강조된다.
- [x] 두 키셋의 토큰이 섞여도 모두 복원되고 강조 위치가 맞다.
- [x] 키셋에 없는 번호, 저장소에 없는 키셋, 괄호가 깨진 토큰이 각각 경고로 표시된다.
- [x] 복원 중에는 키셋이 새로 저장되지 않는다.

## 체크포인트

- [x] CP-01 사이드카 `restore_text`가 여러 키셋, 미복원·깨진 토큰을 구분한다
  - 근거: `sidecar/tests/test_text.py` `RestoreTest` 5개 통과 (샘플 정확 복원, 두 키셋 위치, `ordinal_missing`·`keyset_missing`·깨진 토큰 3종, 복원 시 저장소 바이트 불변, 토큰 없는 입력).
- [x] CP-02 복원 화면이 키셋 목록, 강조, 경고, 복사를 보여 준다
  - 근거: `text-flow.test.tsx` `restores sent output and reports unknown, missing and broken tokens` 통과 (복원으로 보내기 전환, 원문 일치, `저장소에 있음`·`저장소에 없음`, 종류 라벨, 경고 3종).
- [x] CP-03 화면 사양을 작성하고 독립 리뷰를 통과한다
  - 근거: `docs/specs/pages/text-workbench.md`. 독립 리뷰 2회 (`## 예외 케이스`).
- [x] CP-04 현재 코드에서 복원 흐름의 자동 검증을 다시 실행한다
  - 근거: `npm test` 통과. 실제 사이드카로 복원 구간과 경고, 입력 전환 뒤 포커스를 확인했다.

## 최종 사양

텍스트 작업대는 입력에서 키셋을 찾아 복원하고 찾을 수 없거나 형식이 깨진 토큰을 알린다.

## 결정

화면 계약은 텍스트 작업대 사양에 있고 IPC 결정은 ADR 0002를 따른다.

## 예외 케이스

독립 리뷰(2026-11-28, 2회) 처리:

| 지적 | 처리 | 근거 |
| --- | --- | --- |
| [major] 입력이 바뀐 뒤에도 이전 복원 결과가 보이고 복사됨, `복원 중…`이 멈추지 않음 | 수용. 결과·오류·요청 중 상태가 대상 입력을 기억한다. 새 결과 전에는 이전 결과를 흐리게 두고 복사를 막는다. 실패 시 **다시 시도**, 100만 자 초과 시 안내와 **복원 실행** | `text-flow.test.tsx` `restores sent output…` (복사 비활성→활성) |
| [minor] 처리 시간이 토큰 수의 제곱에 비례 | 수용. 261128_001 기록 참조 | `test_many_missing_keysets_restore_in_linear_time` |
| [minor] **복원으로 보내기**를 키보드로 누르면 포커스를 잃음 | 수용. 전환 후 복원 입력에 포커스를 둔다 | `text-flow.test.tsx` `restores sent output…` (activeElement) |
| [확인 필요] 복원한 원문이 일반 클립보드로 기기 밖에 나갈 수 있음 | 이월. 클립보드 정책을 에픽 백로그에 남기고 사양의 알려진 한계에 적었다 | `docs/specs/pages/text-workbench.md` |
| [minor, 2회차] 다시 시도가 성공해도 실패 안내가 남음 | 수용. 요청을 시작할 때 같은 입력의 오류를 지운다 | `text-flow.test.tsx` `clears a restore error once a retry succeeds` (수정 전 실패 확인) |
| [minor, 2회차] 선형 시간 테스트가 이전 구현도 통과시킴 | 수용. 없는 키셋 2만 개, 15초 상한(현재 1.7초, 이전 구현은 수 분) | `test_many_missing_keysets_restore_in_linear_time` |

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

실제 앱 창의 복원과 깨진 토큰 경고를 수동 작업에 이관했다 (CP-02). [실제 창과 키체인 검증](../../manual-task/261128_008_visual-check.md)
