---
id: "261130_004_session-dictionary"
date: "2026-11-30"
task: "텍스트 가리기용 세션 사전"
epic: "2611-veilkit-desktop"
status: progress
related-code: [app/src/features/text/, sidecar/src/veilkit_sidecar/methods.py]
spec: [docs/specs/pages/text-workbench.md, docs/specs/modules/sidecar-rpc.md, docs/specs/flows/sidecar-lifecycle.md]
adr: "0005"
review: pending
links: [agent-work/2611-veilkit-desktop/done/261128_003_text-mask.md]
---

# 텍스트 가리기용 세션 사전

## 목표

사용자가 이번 앱 실행에서 가리고 싶은 단어를 직접 적으면 텍스트 작업대가 해당 리터럴을 탐지·가리기에 적용한다.

## 범위

- 세션 동안만 유지하는 사전 편집. 빈 줄과 중복, 길이·개수 제한을 처리한다.
- `veilkit.DictionaryMatcher`를 사용해 탐지와 가리기에 같은 단어 목록을 전달한다. 파일 처리 설정과 저장소의 사전 영속화는 후속 범위다.
- 필요한 선택 의존성이 없으면 사전 설정을 비활성화한다. 입력 단어와 오류는 로그에 남기지 않는다.

## Acceptance

- [ ] 합성 단어가 일반 탐지와 함께 `DICTIONARY`로 확인되고 가리기 후 정확히 복원된다.
- [ ] 사전 적용 전 입력이나 기존 키셋은 바뀌지 않는다. 앱 재실행 후 목록이 남지 않는다.
- [ ] 의존성 미설치 또는 잘못된 목록에 고정 오류나 상태 안내가 표시된다.

## 체크포인트

- [x] CP-01 공개 API와 선택 의존성으로 합성 단어 탐지·가리기·복원을 확인한다
  - 근거: `uv run --project sidecar --locked --extra files --with 'pyahocorasick>=2.3.1,<3' python -c …`로 선택 의존성 2.3.1에서 확인했다. 사전 없이 탐지되지 않는 합성 단어를 `DictionaryMatcher`로 `DICTIONARY` 위치에 얻고, 이메일과 함께 가린 뒤 임시 암호화 저장소에서 정확히 복원했다.
- [x] CP-02 텍스트 RPC와 편집 컨트롤을 연결하고 잘못된 목록을 검사한다
  - 근거: `detect`·`mask_text`와 세션 사전 편집을 연결했다. `uv run --project sidecar --locked --extra files --no-sync python -m unittest discover -s sidecar/tests` 43개 통과. 잘못된 목록과 의존성 누락의 고정 오류, UTF-16 위치, 기존 토큰 보호를 확인했다. `npm run check`, 기존 화면 테스트 18개와 Ruff 검사 통과.
- [ ] CP-03 실제 사이드카를 쓰는 화면 테스트, 사양과 독립 리뷰를 마무리한다

## 재개 메모

- 다음 단계는 CP-03이다. 실제 사이드카 화면 테스트와 잠금된 Rust 검사를 실행하고 독립 리뷰를 받는다.
- veilkit 011 이행 시 `analyze_text` 후보의 원문 범위와 `apply_text_review` 결과의 `source_*`·`output_*` 범위를 각각 원문·출력 기준 UTF-16으로 변환한다. `DictionaryMatcher` 경로의 후보는 `kind: DICTIONARY`, `sources: ("builtin",)`이므로 출처를 종류로 바꾸지 않는다. 일반 규칙과 겹치는 사전 단어는 병합 뒤 별도 출처로 보존되지 않는다.
