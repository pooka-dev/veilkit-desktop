---
id: "261201_005_windows-ai-payload-smoke"
date: "2026-12-01"
task: "Windows 11 x64 AI용 문서 설치 확인"
status: pending
owner: "Windows 시험 담당자"
related-code: [scripts/build-windows.ps1, src-tauri/tauri.windows.conf.json]
links: [README.md, docs/specs/pages/ai-payload.md]
---

# Windows 11 x64 AI용 문서 설치 확인

## 필요한 권한

Windows 11 x64 PC에 빌드 도구와 WebView2를 설치할 수 있어야 한다.

## 절차

1. [README의 Windows 빌드 지침](../../README.md#windows-11-x64-시험-설치본)에 따라 설치본을 빌드하고 표시된 SHA-256을 확인한다.
2. 설치한 뒤 콘솔을 쓰지 않고 시작 메뉴에서 실행한다. 파일 작업대를 열고 합성 디지털 PDF와 한국어 스캔 PDF, PNG 또는 JPEG를 각각 고른다.
3. 가명화 결과를 확인하고 편집한다. 확인 절차를 거친 복사, 같은 초안의 응답 복원, 다른 초안에서 이전 토큰 보존을 확인한다.
4. JPEG 모드에서 영역을 검토하고 결과의 긴 변, 가림 상태, 동일 파일명 덮어쓰기 거부를 확인한다.

## 완료 조건

- [ ] 기본 스크립트가 NSIS 설치본을 생성하고 설치한 앱이 준비 상태가 된다.
- [ ] 설치 PC의 별도 Tesseract 설치 여부와 관계없이 기본 설치본의 한영 OCR이 작동한다.
- [ ] PDF 텍스트 준비, 응답 복원, JPEG 저장이 명시한 검토 조건을 따른다.

## 체크포인트

- [ ] CP-01 Windows PC에서 빌드와 앱 실행을 확인한다.
- [ ] CP-02 합성 문서의 OCR과 검토 결과를 확인한다.

## 재개 메모

macOS 호스트에서 Windows x64 Rust 교차 검사와 Windows CPython 3.12 의존성 휠 설치 검사를 했다. 실제 NSIS 빌드와 Windows 로그인 세션의 실행은 이 수동 검증에 남겨 둔다.

2026-12-03 Windows 11 Pro 26200 개발 PC 결과 (`261203_001_windows-clean-install`):

- 기본 스크립트로 NSIS 설치본을 만들었다. 최종 코드 빌드의 SHA-256은 `FB94E8C9…A2211B`이다. `/S` 설치와 실행은 `+crt-static`을 적용한 앞선 빌드(`52E8F080…B2A2B18`)로 확인했다. 앱, WebView2, 사이드카가 실행됐고 창 제목은 `Veilkit`이었다.
- 동봉 Python에서 합성 전화·이메일 가리기와 복원을 확인했다. 합성 PNG의 OCR은 0.2초에 한영 텍스트를 읽었다. 화면의 파일 작업대 절차(절차 2~4)는 아직 확인하지 않았다.
- 개발 도구가 없는 PC 확인은 Windows Sandbox로 할 예정이다. 기능을 켜려면 관리자 권한과 재부팅이 필요하다. 점검 도구는 빌드 PC의 `%LOCALAPPDATA%\veilkit-build\sandbox\veilkit-clean.wsb`에 있다 (네트워크 차단, 결과는 `out\result.txt`).
