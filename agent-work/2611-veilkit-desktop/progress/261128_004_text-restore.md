---
id: "261128_004_text-restore"
date: "2026-11-28"
task: "텍스트 복원 화면"
epic: "2611-veilkit-desktop"
status: progress
related-code: [app/src/features/text/, sidecar/src/veilkit_sidecar/methods.py, sidecar/src/veilkit_sidecar/tokens.py]
spec: [docs/specs/pages/text-workbench.md, docs/specs/modules/sidecar-rpc.md]
adr: pending
review: pending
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

- [ ] 가린 결과를 복원 화면으로 보내면 원문과 같은 텍스트가 나오고 복원 구간이 강조된다.
- [ ] 두 키셋의 토큰이 섞여도 모두 복원되고 강조 위치가 맞다.
- [ ] 키셋에 없는 번호, 저장소에 없는 키셋, 괄호가 깨진 토큰이 각각 경고로 표시된다.
- [ ] 복원 중에는 키셋이 새로 저장되지 않는다.

## 체크포인트

- [x] CP-01 사이드카 `restore_text`가 여러 키셋, 미복원·깨진 토큰을 구분한다
  - 근거: `sidecar/tests/test_text.py` `RestoreTest` 5개 통과 (샘플 정확 복원, 두 키셋 위치, `ordinal_missing`·`keyset_missing`·깨진 토큰 3종, 복원 시 저장소 바이트 불변, 토큰 없는 입력).
- [x] CP-02 복원 화면이 키셋 목록, 강조, 경고, 복사를 보여 준다
  - 근거: `text-flow.test.tsx` `restores sent output and reports unknown, missing and broken tokens` 통과 (복원으로 보내기 전환, 원문 일치, `저장소에 있음`·`저장소에 없음`, 종류 라벨, 경고 3종).
- [ ] CP-03 화면 사양을 작성하고 독립 리뷰를 통과한다
- [ ] CP-04 실제 앱 창에서 복원 흐름을 사람이 확인한다 (agent-work/manual-task/261128_008_visual-check.md CP-02)

## 예외 케이스

독립 리뷰 1회차(2026-11-28) 처리:

| 지적 | 처리 | 근거 |
| --- | --- | --- |
| [major] 입력이 바뀐 뒤에도 이전 복원 결과가 보이고 복사됨, `복원 중…`이 멈추지 않음 | 수용. 결과·오류·요청 중 상태가 대상 입력을 기억한다. 새 결과 전에는 이전 결과를 흐리게 두고 복사를 막는다. 실패 시 **다시 시도**, 100만 자 초과 시 안내와 **복원 실행** | `text-flow.test.tsx` `restores sent output…` (복사 비활성→활성) |
| [minor] 처리 시간이 토큰 수의 제곱에 비례 | 수용. 261128_001 기록 참조 | `test_many_missing_keysets_restore_in_linear_time` |
| [minor] **복원으로 보내기**를 키보드로 누르면 포커스를 잃음 | 수용. 전환 후 복원 입력에 포커스를 둔다 | `text-flow.test.tsx` `restores sent output…` (activeElement) |
| [확인 필요] 복원한 원문이 일반 클립보드로 기기 밖에 나갈 수 있음 | 이월. 클립보드 정책을 에픽 백로그에 남기고 사양의 알려진 한계에 적었다 | `docs/specs/pages/text-workbench.md` |

## 재개 메모

- 2026-11-28 착수.
