---
id: "261130_004_session-dictionary"
date: "2026-11-30"
task: "텍스트 가리기용 세션 사전"
epic: "2611-veilkit-desktop"
status: done
completed-at: "2026-11-30"
related-code: [app/src/features/text/, sidecar/src/veilkit_sidecar/methods.py]
spec: [docs/specs/pages/text-workbench.md, docs/specs/modules/sidecar-rpc.md, docs/specs/flows/sidecar-lifecycle.md]
adr: "0005"
review: "passed (2026-11-30, rounds 3)"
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

- [x] 합성 단어가 일반 탐지와 함께 `DICTIONARY`로 확인되고 가리기 후 정확히 복원된다.
- [x] 사전 적용 전 입력이나 기존 키셋은 바뀌지 않는다. 앱 재실행 후 목록이 남지 않는다.
- [x] 의존성 미설치 또는 잘못된 목록에 고정 오류나 상태 안내가 표시된다.

## 체크포인트

- [x] CP-01 공개 API와 선택 의존성으로 합성 단어 탐지·가리기·복원을 확인한다
  - 근거: `uv run --project sidecar --locked --extra files --with 'pyahocorasick>=2.3.1,<3' python -c …`로 선택 의존성 2.3.1에서 확인했다. 사전 없이 탐지되지 않는 합성 단어를 `DictionaryMatcher`로 `DICTIONARY` 위치에 얻고, 이메일과 함께 가린 뒤 임시 암호화 저장소에서 정확히 복원했다.
- [x] CP-02 텍스트 RPC와 편집 컨트롤을 연결하고 잘못된 목록을 검사한다
  - 근거: `detect`·`mask_text`와 세션 사전 편집을 연결했다. `uv run --project sidecar --locked --extra files --no-sync python -m unittest discover -s sidecar/tests` 43개 통과. 잘못된 목록과 의존성 누락의 고정 오류, UTF-16 위치, 기존 토큰 보호를 확인했다. `npm run check`, 기존 화면 테스트 18개와 Ruff 검사 통과.
- [x] CP-03 실제 사이드카를 쓰는 화면 테스트, 사양과 독립 리뷰를 마무리한다
  - 근거: `npm test` 25개, 개발·동봉 Python의 사이드카 테스트 각각 46개, 잠금된 Rust 테스트 22개 통과. 화면·RPC·사이드카 시작 사양을 갱신했다. `fe38cad`의 최종 독립 리뷰에서 2차 지적이 해소됐고 새 결함과 차단 항목은 모두 0건이었다.

## 최종 사양

텍스트 가리기에서 **세션 사전**을 열고 한 줄에 한 단어를 입력한다. 빈 줄과 중복을 빼고 서로 다른 단어 100개, 단어당 128 코드 포인트를 허용한다. 적용한 목록은 탐지와 가리기에 함께 쓰이고 앱을 종료하면 사라진다. 새 사전을 적용하면 이전 출력을 숨긴다. 복원 한도를 넘는 가리기 요청에는 고정 오류를 표시한다. 페이지와 RPC 계약은 [텍스트 작업대](../../../docs/specs/pages/text-workbench.md)와 [사이드카 계약](../../../docs/specs/modules/sidecar-rpc.md)에 기록했다.

## 예외 케이스

- 목록이 잘못됐으면 편집 내용과 적용 중인 목록, 키셋을 그대로 두고 고정 오류를 표시한다. 의존성이 없으면 편집을 비활성화하고 일반 규칙은 계속 사용할 수 있다.
- 사전이 기존 토큰이나 임시 표식에 일치하지 않도록 표식 문자를 고른다. 가린 결과는 앱 재실행 후 사전 없이도 복원된다.
- 1차 독립 리뷰에서 발견한 blocking을 재현했다. 짧은 사전 단어 18만 개가 가려지면 출력이 복원 가능한 8,388,608 코드 포인트를 넘었다. 복원 요청의 코드 포인트와 JSON 전송 한도를 키셋 저장 전에 확인하도록 고쳤다. 사이드카 회귀 검사에서 고정 오류, 기존 저장소 바이트 보존, JSON 이스케이프와 두 자리 서수의 경계를 확인했다.
- 1차 리뷰의 minor 세 건을 반영했다. 기본 평면의 표식이 사전에 모두 있으면 보조 평면을 사용한다. 실행 중 의존성을 잃으면 공유 기능 상태를 갱신하고, 알림을 표시한 뒤 일반 규칙으로 다시 탐지한다. 실패한 가리기는 명시적으로 다시 요청할 때만 실행한다. 일반 탐지와 겹치는 사전 일치가 우선순위에 따라 한 종류로 표시된다는 내용을 화면 사양에 추가했다.
- 2차 독립 리뷰에서 1차 지적 네 건이 모두 해소됐다. 새 minor에서 기존 사전이 의존성 복구 후에도 비활성인 것을 재현했다. 비활성 상태의 탐지와 가리기 직전에 지원 여부를 확인해 복구 시 같은 요청부터 세션 목록을 다시 사용하도록 고쳤다. 자동 탐지, **다시 탐지**, 가리기에서 각각 의존성 미설치 프로세스를 설치된 프로세스로 교체해 확인했다.
- 실제 WKWebView에서 창 크기·테마·키보드 포커스·재실행은 [261128_008 CP-06](../../manual-task/261128_008_visual-check.md)에 남아 있다. 개발 도구 없는 macOS에서 새 설치본을 쓰는 검증은 [261130_002](../../manual-task/261130_002_clean-install-check.md)에서 확인한다.

## 결정

화면의 메모리에 적용 목록을 유지하고 기존 텍스트 RPC에 선택 필드로 전달한다. 기존 메서드 허용 목록과 키셋 저장 형식을 유지한다. 개발 환경과 설치본의 잠금 런타임에 `pyahocorasick`을 넣고 [ADR 0005](../../../docs/adr/0005-bundled-python.md)의 동봉 목록에 반영했다.

## 검증

- `uv run --project sidecar --locked --extra files --no-sync python -m unittest discover -s sidecar/tests` 46개 통과. Ruff 린트와 포맷 확인 통과.
- `npm run check`, `npm --workspace app run build` 통과. `npm test` 25개 통과. 세션 사전 테스트 6개는 실제 사이드카로 정상 왕복, 새 앱 화면과 사이드카 프로세스에서의 재실행, 오류·의존성 미설치와 실행 중 의존성의 누락·복구를 확인했다. jsdom에서는 모달 열기·닫기를 대체하고 복원 한도 오류의 UI 표시는 RPC 오류 대역으로 확인했다.
- `cargo test --manifest-path src-tauri/Cargo.toml --locked` 22개 통과. 잠금 해제 macOS 키체인이 필요한 테스트 1개는 명령 기본 설정에 따라 제외됐다.
- `npm run stage:sidecar` 통과. 동봉 CPython 3.12.12를 `PATH=/usr/bin:/bin`, `-I -B -X utf8`로 실행해 동일한 사이드카 테스트 46개 통과. DMG 재빌드는 생략했다.
- 3차 독립 리뷰는 `c094c00..fe38cad`를 확인했다. 입력 수정, **다시 탐지**, 복구 직후 **가리기**에서 기존 사전이 다시 적용됐고, `DICTIONARY`·`EMAIL` 표시와 원문 복원이 일치했다. 의존성을 잃었을 때 일반 탐지로 돌아가는 동작, 출력 한도와 기존 토큰 보호도 유지됐다.

## 재개 메모

- veilkit 011 이행 시 `analyze_text` 후보의 원문 범위와 `apply_text_review` 결과의 `source_*`·`output_*` 범위를 각각 원문·출력 기준 UTF-16으로 변환한다. `DictionaryMatcher` 경로의 후보는 `kind: DICTIONARY`, `sources: ("builtin",)`이므로 출처를 종류로 바꾸지 않는다. 일반 규칙과 겹치는 사전 단어는 병합 뒤 별도 출처로 보존되지 않는다.
