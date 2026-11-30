---
id: "261201_004_ai-payload-windows"
date: "2026-12-01"
task: "AI용 파일 검토 및 Windows 설치본"
epic: "misc"
status: done
completed-at: "2026-12-01"
related-code: [app/src/features/files, sidecar/src/veilkit_sidecar, src-tauri, native, scripts]
spec: [docs/specs/pages/ai-payload.md, docs/specs/pages/file-workbench.md, docs/specs/modules/sidecar-rpc.md, docs/specs/flows/sidecar-lifecycle.md]
adr: "0011"
review: "passed (2026-12-01, rounds 3)"
links: [agent-work/manual-task/261201_005_windows-ai-payload-smoke.md]
---

# AI용 파일 검토 및 Windows 설치본

## 목표

PDF와 이미지에서 공유용 텍스트를 먼저 준비하고, 사용자가 검토한 결과로 AI 요청을 작성한다. Windows x64 PC에서 시험용 설치본을 만들 수 있도록 한다.

## 범위

디지털 PDF 텍스트, 로컬 OCR, 가명화 및 응답 복원, 승인된 페이지 JPEG, Windows 빌드와 검증 안내.

## Acceptance

- [x] 디지털·스캔·혼합 PDF와 PNG·JPEG에서 검토 가능한 가명화 텍스트를 준비한다.
- [x] 검토된 텍스트를 복사하고 같은 작업의 정확한 토큰을 복원한다.
- [x] 레이아웃이 필요하면 검토한 페이지를 불투명 가림을 적용한 1024px 이하 JPEG로 내보낸다.
- [x] Windows에서 로컬 OCR 경로를 시험할 수 있는 x64 설치본 빌드 명령과 결과 경로가 있다.

## 체크포인트

- [x] CP-01 추출, 가명화, 가림 결과와 검토 화면을 연결한다.
  - 근거: 사이드카 PDF·JPEG 테스트, 화면의 검토 무효화·복원·JPEG 승인 테스트, macOS 동봉 Vision 실물 검증.
- [x] CP-02 Windows OCR 및 설치본 빌드 경로를 구현한다.
  - 근거: Windows x64로 두 Rust 대상의 clippy, CPython 3.12 Windows 잠금 휠 6개 설치 검사, macOS 호스트의 한영 Tesseract TSV 확인, PowerShell NSIS 빌드 명령과 설치 가이드.
- [x] CP-03 인접 테스트, 패키징 검증과 독립 리뷰를 완료한다.
  - 근거: npm 33개, Python 56개, Rust 22개 통과 및 키체인 수동 검사 1개 제외. macOS 앱 빌드와 코드 서명 검사, 독립 검토 3회. Windows 설치·실행은 별도 수동 작업에 기록했다.

## 최종 사양

[AI용 문서 준비](../../../docs/specs/pages/ai-payload.md)를 따른다. 일반 디지털 PDF는 텍스트를 읽는다. 스캔, 삽입 이미지 또는 일부 가림과 비표시가 있는 페이지는 OCR을 사용한다. 추출 상태를 표시하고 확인을 거친 Markdown을 복사한다. 레이아웃 JPEG는 검토한 페이지와 영역을 반영하고 원본 레이어 없이 저장한다.

## 예외 케이스

- 이전 초안의 토큰이 현재 값으로 복원되는 문제를 초안 접미사로 막았다.
- 가림 도형, 투명 글자, 흰색 글자를 감지하면 표시 픽셀로 추출한다. 사용자의 표시 내용 전용 OCR 옵션은 PDF 텍스트 레이어를 읽지 않는다.
- JPEG 렌더링을 네이티브 대화 상자 이전에 마치고, 저장은 선택한 폴더 핸들을 이용한다.
- Windows 콘솔 없는 실행에서 사이드카 표준 오류는 NUL 장치에 연결한다. 모델 파일만 있는 Tesseract에서도 TSV를 명시적으로 활성화한다.

## 결정

[ADR 0011](../../../docs/adr/0011-local-ai-file-payload.md). 기존 Tauri 경로에서 로컬 텍스트와 JPEG를 준비한다. Windows NSIS의 기본 OCR은 Tesseract다. 패키지 ID가 필요한 WinRT 워커도 빌드한다.

## 검증

- `npm run check`, `npm test` 33개.
- `uvx ruff@0.15.1 check sidecar`, `uvx ruff@0.15.1 format --check sidecar`, `uv run --project sidecar --locked --extra files python -m unittest discover -s sidecar/tests` 56개.
- `cargo fmt`, `cargo clippy`, `cargo test` 22개 통과, macOS 키체인 별도 테스트 1개 제외. Rust 앱과 워커 Windows x64 교차 검사 통과.
- `npm run build -- --bundles app` 및 `codesign --verify --strict` 통과. 동봉 사이드카에서 디지털 PDF, 실제 Vision 한영 스캔 PDF·PNG·회전 JPEG, 토큰 복원, 1024×512 JPEG를 확인했다.
- macOS Tesseract에 한영 모델을 설치해 합성 이미지의 한국어와 이메일 좌표를 TSV로 확인했다.
