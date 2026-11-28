---
id: "261128_005_file-workbench"
date: "2026-11-28"
task: "단일 파일 가리기·복원"
epic: "2611-veilkit-desktop"
status: pending
related-code: []
spec: []
adr: pending
review: pending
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

- [ ] CP-01 사이드카 파일 메서드와 경로 검증을 구현한다

## 재개 메모

- 261128_001–004 완료 후 착수한다.
