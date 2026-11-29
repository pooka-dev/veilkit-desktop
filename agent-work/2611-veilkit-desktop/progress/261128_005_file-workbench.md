---
id: "261128_005_file-workbench"
date: "2026-11-28"
task: "단일 파일 가리기·복원"
epic: "2611-veilkit-desktop"
status: progress
related-code: [sidecar/src/veilkit_sidecar/files.py, sidecar/tests/test_files.py, scripts/build-file-formats.sh]
spec: [docs/specs/modules/sidecar-rpc.md]
adr: "파일 선택 경계 ADR은 Rust 연결 시 검토"
review: "선행 코드 독립 리뷰 2회, 편집기 검증 이월"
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

- [ ] 형식마다 합성 파일을 가리고 같은 화면에서 복원하면 CSV·MD는 원본과 바이트가 같고, Office 파일은 복원본이 열린다.
- [ ] 16 MiB를 넘거나 ZIP 한도를 넘는 파일은 처리 전에 이유와 함께 거부된다.
- [ ] 원본 파일은 바뀌지 않는다.

## 체크포인트

- [x] CP-01 내부 사이드카 파일 메서드와 입력·출력 제한을 검증한다
  - 근거: Office extras와 네이티브 휠을 설치한 상태에서 사이드카 테스트 37개 통과. CSV·Markdown의 바이트 왕복, DOCX·XLSX 파서 재열기, HWPX의 ZIP 무결성과 섹션 복원, 한도·링크·덮어쓰기 방지, 진단 출력 차단을 확인했다.
- [ ] CP-02 Rust에서 대화상자·끌어놓기 출처를 확인하고 승인한 경로만 사이드카에 보낸다
- [ ] CP-03 화면에서 파일 형식과 옵션을 선택하고 가리기·복원을 왕복 검증한다

## 예외 케이스

- 독립 리뷰에서 발견한 XLSX 원문 포함 경고, 출력 폴더 이동 시 임시 파일 정리, 네이티브 휠 로드 오류, 합성 HWPX의 OPF 네임스페이스를 수정했다. 재검토에서 수정 경로와 네이티브 로드 실패·출력 경합을 확인했다.
- HWPX 테스트는 파일 형식 어댑터의 왕복만 확인했다. 실제 HWPX 편집기에서 복원본을 여는 검증은 CP-03에 남아 있다.
- veilkit CSV 어댑터가 LF 줄바꿈과 따옴표를 정규화할 수 있다. 원본 바이트가 바뀌면 `FILE_ROUND_TRIP_FAILED`로 실패하고 결과는 공개하지 않는다. 일반 CSV에서도 바이트를 보존하는 작업은 라이브러리와 함께 확인한다.

## 재개 메모

- 2026-11-29 선행 작업으로 내부 사이드카 메서드, Office extras 및 CSV·Markdown 네이티브 휠 준비를 진행했다. 파일 메서드는 화면의 일반 `rpc` 허용 목록에서 차단한다.
- Rust 연결 전에 261128_001–004의 실제 앱 검증을 마무리한다. 다음 단계는 Rust가 입력과 출력 권한을 따로 확인하고 파일 작업대에서 그 권한을 사용하도록 연결하는 것이다.
