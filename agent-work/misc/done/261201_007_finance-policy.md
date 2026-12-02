---
id: "261201_007_finance-policy"
date: "2026-12-01"
task: "Desktop 한국 금융정보 확장 탐지"
epic: "misc"
status: done
completed-at: "2026-12-01"
related-code: ["app/src/features/", "sidecar/src/veilkit_sidecar/", "src-tauri/src/"]
spec: ["docs/specs/pages/settings.md", "docs/specs/pages/text-workbench.md", "docs/specs/pages/file-workbench.md", "docs/specs/pages/ai-payload.md", "docs/specs/flows/bulk-workbench.md", "docs/specs/modules/sidecar-rpc.md"]
adr: "기존 VeilKit 탐지 정책과 Desktop 요청 경로 사용"
review: "passed (2026-12-01, rounds 2)"
links: ["https://learn.microsoft.com/en-us/power-bi/create-reports/sample-financial-download"]
---

# Desktop 한국 금융정보 확장 탐지

## 목표

사용자가 VeilKit Desktop에서 국내 계좌·카드 확장 탐지를 선택하고 실제 XLSX를 가리고 복원할 수 있다.

## 범위

기기 로컬 설정, 텍스트, 단일·벌크 XLSX, PDF·이미지 AI용 텍스트 요청에 기존 VeilKit 0.2.0 탐지 정책을 연결한다.

## Acceptance

- [x] 기본값 꺼짐과 설정 지속성을 확인한다.
- [x] XLSX 탐지한 값 모드와 복원이 동작하며 기존 마스킹 범위 선택을 유지한다.
- [x] 공개 Excel 문서와 합성 금융 예시를 추가한 사본에서 가리기·복원 및 정상 셀 보존을 확인한다.

## 체크포인트

- [x] CP-01 설정과 요청 계약을 연결한다.
  - 근거: 설정의 기본값, 지속성, 텍스트/파일/벌크 요청과 AI 초안의 정책 변경을 화면 및 사이드카 테스트에서 확인했다.
- [x] CP-02 실제 XLSX 검증과 프로젝트 검사 결과를 기록한다.
  - 근거: 공개 원본, 합성 예시 사본, Office 회귀용 파일을 실제 사이드카로 가리고 복원했다. 화면 34개, 사이드카 59개, Rust 23개 테스트를 통과했다.
- [x] CP-03 현재 사양과 독립 검토를 완료한다.
  - 근거: AI용 텍스트는 추출 당시 정책으로 공유 여부를 판단하고 이미 공유한 초안의 복원을 유지한다. 재검토에서 차단·중대 결함이 없었다.

## 최종 사양

설정 → 텍스트의 한국 금융정보 확장 탐지는 기본으로 꺼져 있다. 켜면 텍스트 탐지 및 가리기, 단일·벌크 XLSX의 탐지한 값 모드, PDF·이미지의 AI용 텍스트에 적용된다. 벌크 재시도는 시작 시 설정을 사용한다. 복원은 가리기 때 생성한 키셋과 원래 엔진을 사용한다.

## 예외 케이스

XLSX 탐지한 값 모드는 숫자 셀과 별도 열 헤더를 이용한 문맥 추론까지 확장하지 않는다. 최초 탐지한 값의 반복 출현은 통합 문서 전체에서 처리할 수 있다. 범위 안의 숫자 셀은 openpyxl의 값이 있는 모든 셀 모드에서 가릴 수 있다. AI 초안은 설정을 바꾸면 공유 전에 다시 추출해야 하며 기존 초안의 응답 복원은 재추출 전까지 유지된다.

## 결정

기존 VeilKit 0.2.0의 선택 정책을 연결했다. 옵션을 바꾸기 전의 기본 탐지 정책과 복원 계약을 유지한다.

## 검증

- Microsoft Financial Sample 원본의 값이 있는 셀 11,216개와 표 `A1:P701`이 두 설정에서 모두 보존됐다. 원본 SHA-256은 `c3f17156ab7c192571ecfc742e88c16a4b7243a4d4b4a420fcb68dec44e10196`이다.
- 사본의 합성 메모 6셀 중 기본값은 4셀을 가리고, 그중 2셀은 목표 금융정보 경계가 일부 남았다. 옵션을 켜면 6셀의 목표 범위를 모두 가렸다. 식별자 원문이 시트 XML에 없는지 확인했다. 범위 안의 숫자 및 문맥 없는 문자열과 고유한 범위 밖 값은 유지됐다.
- 같은 사본에서 숫자형·숫자 문자열 식별자 2셀을 값이 있는 모든 셀 모드의 대상으로 지정했다. 두 셀을 가린 뒤 원래 값·타입을 복원했고 인접 셀은 그대로였다.
- Office 회귀용 XLSX의 수식 1개와 병합 영역 1개를 보존했다. 세 파일 모두 셀 값·타입·표 및 병합 구조가 복원됐다. OOXML 패키지 바이트는 재저장 과정에서 달라졌다.
- Apple Silicon macOS DMG를 빌드했다. DMG 체크섬과 앱 코드 서명 검증을 통과했고, 읽기 전용으로 연결한 DMG의 사이드카에서 세 워크북 검증을 반복했다. 가리기와 내부 복원 확인을 포함한 7회 중앙값은 원본 305.4 ms(끔)·312.4 ms(켬), 합성 값 사본 392.1 ms(끔)·391.7 ms(켬)였다. 공증, Windows, umya와 실제 벌크 창에서의 전체 왕복은 이 검증에 포함하지 않았다.
- `npm run check`, `npm test`, sidecar unittest, Ruff 검사·포맷, Cargo 포맷·Clippy·테스트, `git diff --check`를 통과했다. 로그인 키체인 테스트 1개는 기본 실행에서 제외됐다. 실제 XLSX 왕복에는 macOS openpyxl을 사용했다.
