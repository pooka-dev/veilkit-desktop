# ADR-0001 Tauri 2 셸과 macOS Apple Silicon 우선 지원

- **Status** Accepted
- **Date** 2026-11-28
- **Refs** `261128_001_scaffold`
- **Supersedes** 없음

## Context

veilkit은 Python 라이브러리이며 선택 extras와 Rust 네이티브 휠을 가진다. 어떤 셸을 쓰든 앱에 CPython을 동봉해야 한다. 플레이그라운드는 이후 실제 데스크톱 앱의 시작점이므로 트레이, 전역 단축키, 클립보드(이미지 포함), 파일 끌어놓기를 셸에서 제공해야 한다. 사용자는 Tauri 2와 macOS를 먼저 선택했다.

## Decision

- Rust로 작성한 Tauri 2 셸이 창, 메뉴, 클립보드를 관리하고 시스템 WKWebView에서 React 정적 번들을 연다.
- 첫 대상은 macOS 13 이상 Apple Silicon이다. Windows는 같은 구조로 이후 검토한다.
- 화면은 Vite로 빌드한 정적 파일이며 런타임에 Node를 실행하지 않는다.
- 프로젝트 루트는 npm 워크스페이스이고 `app/`(화면), `src-tauri/`(셸), `sidecar/`(Python)로 나눈다.

## Alternatives

| 검토한 선택 | 판단 근거 |
| --- | --- |
| Electron (pooka 데스크톱 경로 재사용) | 빌드 파이프라인은 검증됐지만 Chromium과 Node를 함께 싣는다. pooka 측정에서 채팅 화면 RSS가 Electron 900 MiB, WebKit 689 MiB였다. 이 앱은 Node 런타임이 필요 없다. |
| pywebview | Python에서 바로 API를 노출해 가장 빨리 띄울 수 있지만 트레이와 전역 단축키를 따로 붙여야 하고 패키징이 PyInstaller에 묶인다. |
| pooka WebKit (Swift AppKit) | macOS 전용이며 셸 기능을 모두 직접 구현해야 한다. |

## Consequences

- 셸 크기가 작고 공식 플러그인으로 데스크톱 기능을 얻는다.
- Rust 툴체인이 개발 요구 사항에 추가된다.
- CPython 동봉과 서명은 별도 작업(261128_007)에서 다룬다. 번들 구성은 [ADR 0005](0005-bundled-python.md)를 따른다.
