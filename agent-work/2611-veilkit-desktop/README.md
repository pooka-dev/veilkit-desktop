# Veilkit Desktop 플레이그라운드

- **상태** 진행 중
- **시작일** 2026-11-28

## 목표

macOS에서 설치한 앱 하나로 veilkit의 가리기와 복원을 텍스트, 단일 파일, 폴더 벌크, 클립보드 입력에 대해 시험할 수 있다. 모든 결과에는 키셋 ID와 왕복 검증 결과가 함께 보인다. 원문과 키셋은 기기 밖으로 나가지 않는다.

## 배경

veilkit은 로컬 Python 라이브러리이며 데스크톱 앱 패키징을 목표로 한다. 이 플레이그라운드는 실제 앱의 시작점이자 veilkit 공개 API의 공백을 찾는 도구다. 셸은 Tauri 2, 첫 대상은 macOS Apple Silicon이다. [ADR 0001](../../docs/adr/0001-desktop-shell.md)

## 작업

| ID | 제목 | 상태 |
| --- | --- | --- |
| [261128_001_scaffold](done/261128_001_scaffold.md) | 저장소 골격과 사이드카 왕복 | done |
| [261128_002_keyset-store](done/261128_002_keyset-store.md) | 키체인 키와 암호화 키셋 저장소 | done |
| [261128_003_text-mask](done/261128_003_text-mask.md) | 텍스트 가리기 화면 | done |
| [261128_004_text-restore](done/261128_004_text-restore.md) | 텍스트 복원 화면 | done |
| [261128_005_file-workbench](progress/261128_005_file-workbench.md) | 단일 파일 가리기·복원 | progress |
| [261128_006_bulk](progress/261128_006_bulk.md) | 폴더 벌크 처리와 manifest | progress |
| [261128_007_packaging](progress/261128_007_packaging.md) | CPython 동봉과 macOS 설치본 | progress |
| [261128_008_visual-check](../manual-task/261128_008_visual-check.md) | 실제 앱 창과 키체인 검증 | in-progress |
| [261130_001_file-window-check](../manual-task/261130_001_file-window-check.md) | 네이티브 파일·벌크 작업대와 Office 편집기 검증 | pending |
| [261130_002_clean-install-check](../manual-task/261130_002_clean-install-check.md) | 개발 도구 없는 macOS 설치와 왕복 검증 | pending |
| [261130_003_distribution-signing](../manual-task/261130_003_distribution-signing.md) | 외부 배포용 macOS 서명·공증 | pending |
| [261130_004_session-dictionary](progress/261130_004_session-dictionary.md) | 텍스트 가리기용 세션 사전 | progress |

## 백로그

- 클립보드 전역 단축키와 메뉴 막대 메뉴 (P1)
- 이미지 영역 가리기 편집기 (P1)
- `ProsePolisher` 문법 보정 비교 (P1, Kiwi 설치 여부 확인 필요)
- 감시 폴더, Finder 빠른 동작 (P2)
- RocksDB 저장소, PDF·OCR (P2, veilkit 출시 이후)
- veilkit에 전달할 API 공백 정리: [사이드카 사양의 알려진 한계](../../docs/specs/modules/sidecar-rpc.md#알려진-한계)
- 단일 인스턴스 처리: 같은 식별자의 두 앱이 첫 실행을 동시에 하면 키체인 키를 서로 덮어쓸 수 있다 (리뷰 1회차 이월)
- 클립보드 정책: 복원한 원문이 Universal Clipboard·클립보드 관리자로 나가는 것을 막을지 결정 (리뷰 1회차 이월, 클립보드 단축키 작업과 함께)
- CI: macOS 러너에서 사이드카·화면·Rust 테스트 실행. `veilkit-oss` 의존을 체크아웃 경로로 받을지 버전 고정 휠로 받을지 먼저 정한다

## 회고

<!-- 종료 시 결과와 남은 후속 작업을 적는다. -->
