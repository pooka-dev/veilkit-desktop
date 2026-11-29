---
id: "261128_005_file-workbench"
date: "2026-11-28"
task: "단일 파일 가리기·복원"
epic: "2611-veilkit-desktop"
status: done
completed-at: "2026-11-30"
related-code: [app/src/features/files/, src-tauri/src/files.rs, sidecar/src/veilkit_sidecar/files.py, sidecar/tests/test_files.py]
spec: [docs/specs/modules/sidecar-rpc.md, docs/specs/pages/file-workbench.md]
adr: "0006"
review: "passed (2026-11-30, rounds 3)"
links: []
---

# 단일 파일 가리기·복원

## 목표

DOCX, HWPX, XLSX, CSV, Markdown 파일 하나를 끌어놓거나 골라 같은 형식으로 가리고, 키셋 ID와 함께 저장한 뒤 바로 복원해 볼 수 있다.

## 범위

- 사이드카 `mask_file`, `restore_file`. 파일은 바이트가 아닌 경로로 전달하고 Rust가 대화상자·끌어놓기 출처를 확인한다.
- 형식별 옵션 (CSV 헤더·열·방식, XLSX 시트·행·열·헤더·방식·엔진), Office 한도 사전 검사
- 원본 덮어쓰기 금지, 같은 폴더 임시 파일 후 이름 변경
- 설치되지 않은 extras·네이티브 휠은 `capabilities`에 따라 비활성화
- 의존 추가: `veilkit[docx,hwpx,xlsx]`, 네이티브 휠 빌드 방법 결정
- 제외: 이미지 영역 편집기 (백로그)

## Acceptance

- [x] 합성 CSV·Markdown은 가리기 후 복원하면 원본과 바이트가 같고, Office 3종 복원 결과는 형식별 구조 검사를 통과한다. 화면에서 가리기 결과의 키셋 ID를 유지한 채 복원할 수 있다.
- [x] 16 MiB를 넘거나 ZIP 한도를 넘는 파일은 처리 전에 이유와 함께 거부된다.
- [x] 원본 파일은 바뀌지 않는다.

## 체크포인트

- [x] CP-01 내부 사이드카 파일 메서드와 입력·출력 제한을 검증한다
  - 근거: Office extras와 네이티브 휠을 설치한 상태에서 사이드카 테스트 37개 통과. CSV·Markdown의 바이트 왕복, DOCX·XLSX 파서 재열기, HWPX의 ZIP 무결성과 섹션 복원, 한도·링크·덮어쓰기 방지, 진단 출력 차단을 확인했다.
- [x] CP-02 Rust에서 대화상자·끌어놓기 출처를 확인하고 승인한 경로만 사이드카에 보낸다
  - 근거: Rust 테스트에서 내보내는 선택 정보, 경로 문자열·이전 ID 거부, 비정규 파일과 크기 제한, 실제 사이드카 Markdown 왕복을 확인했다. 입력과 출력 폴더 교체는 사이드카 테스트에서 거부했다.
- [x] CP-03 화면에서 파일 형식과 옵션을 선택하고 가리기·복원을 왕복 검증한다
  - 근거: `npm test` 17개 중 파일 작업대 2개에서 CSV 가리기·복원 옵션, 키셋 ID와 결과, 미설치 형식과 한도 안내를 확인했다. 파일 5종 바이트·구조 검사는 사이드카 38개에서 통과했다.
- [x] CP-04 추가한 셸 권한 경계와 화면의 독립 리뷰를 통과한다
  - 근거: `fa6c4d9`의 네이티브 선택·드롭, Rust 발급 ID, 사이드카 inode 검사와 새 출력의 원자적 공개를 독립 리뷰했다. 일반 RPC에서 `init`, `mask_file`, `restore_file` 호출 거부와 출력 링크 및 원본 덮어쓰기 거부를 Rust·사이드카 테스트로 확인했다. 추가 차단 항목은 없었다.

## 최종 사양

파일 작업대는 네이티브 파일 선택과 새 결과 위치를 사용한다. 화면은 Rust가 발급한 선택 ID에 대해 가리기 또는 복원을 요청한다. 파일 내용은 사이드카에서 처리한다.

## 예외 케이스

- 독립 리뷰에서 발견한 XLSX 원문 포함 경고, 출력 폴더 이동 시 임시 파일 정리, 네이티브 휠 로드 오류, 합성 HWPX의 OPF 네임스페이스를 수정했다. 재검토에서 수정 경로와 네이티브 로드 실패·출력 경합을 확인했다.
- 실제 Finder 드롭과 네이티브 패널, Office 복원본을 편집기에서 여는 검증은 [수동 작업](../../manual-task/261130_001_file-window-check.md)으로 분리했다.
- veilkit CSV 어댑터가 LF 줄바꿈과 따옴표를 정규화할 수 있다. 원본 바이트가 바뀌면 `FILE_ROUND_TRIP_FAILED`로 실패하고 결과는 공개하지 않는다. 일반 CSV에서도 바이트를 보존하는 작업은 라이브러리와 함께 확인한다.

## 결정

입출력 선택과 파일 식별은 [ADR 0006](../../../docs/adr/0006-native-file-selection.md)에 기록했다.

## 검증

- `uv run --project sidecar --locked --extra files python -m unittest discover -s sidecar/tests` 38개 통과. Ruff 검사와 포맷 통과.
- `npm run check`, `npm --workspace app run build` 통과. `npm test` 17개 통과.
- `cargo fmt --manifest-path src-tauri/Cargo.toml --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings` 통과. `cargo test --manifest-path src-tauri/Cargo.toml --locked` 16개 통과, 키체인 수동 테스트 1개 제외.

## 독립 리뷰

- `src-tauri/src/files.rs`의 선택 입력·저장 경로 승인, `src-tauri/src/commands.rs`의 화면 RPC 목록, `src-tauri/capabilities/default.json`의 `main` 창 범위, `sidecar/src/veilkit_sidecar/files.py`의 식별자·덮어쓰기 검사를 대조했다. 파일 작업대와 지원 어댑터의 확인 범위에서 새 차단 결함을 발견하지 못했다.
- 리뷰 검증에서 사이드카 39개, 화면 18개, Rust 22개와 `npm run check`가 통과했다. 키체인 실기 테스트 1개는 자동 검사에서 제외됐다. 실제 Finder·Office 검증은 261130_001에 기록한다.
