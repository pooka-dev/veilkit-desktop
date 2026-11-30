---
id: "261130_001_file-window-check"
date: "2026-11-30"
task: "macOS 단일 파일·벌크 작업대와 Office 복원본 열기 확인"
status: pending
owner: "저장소 관리자"
related-code: [app/src/features/files/, app/src/features/bulk/, src-tauri/src/files.rs, src-tauri/src/bulk/]
links: [agent-work/2611-veilkit-desktop/progress/261128_005_file-workbench.md, agent-work/2611-veilkit-desktop/progress/261128_006_bulk.md, docs/specs/pages/file-workbench.md, docs/specs/flows/bulk-workbench.md]
---

# macOS 단일 파일·벌크 작업대와 Office 복원본 열기 확인

## 필요한 권한

macOS 로그인 세션, 테스트 파일을 쓸 임시 폴더, DOCX·HWPX·XLSX를 열 수 있는 편집기.

## 절차

1. 파일 의존성을 설치하고 `VEILKIT_TEST_PROFILE="$(mktemp -d)/profile" npm run dev`로 연다. 모든 파일을 합성 값으로 만든다.
2. Finder에서 파일을 끌어놓고 **파일 선택**으로도 연다. 두 파일을 함께 놓기, 열기 취소, 저장 취소, 기존 파일명 선택을 각각 확인한다.
3. 형식마다 파일을 가린 다음 **복원으로 전환**을 눌러 저장된 가림 파일을 고르고 복원한다. CSV와 Markdown 복원 출력은 원본과 `cmp`하고, Office 3종은 편집기에서 복원본을 열어 합성 원문이 맞는지 본다.
4. 창을 최소 폭으로 줄이고 다크 모드를 켜서 긴 파일명, 결과와 오류를 읽을 수 있는지 본다. 탭과 Enter로 파일 선택과 저장을 조작한다.
5. 벌크 화면에 하위 폴더와 실패 파일이 섞인 합성 폴더를 놓는다. 별도 결과 폴더로 가리면서 일시정지·계속·취소를 확인하고 남은 파일을 다시 처리한다. manifest가 있는 폴더를 골라 새 폴더로 복원한다.

## 완료 조건

- [ ] 네이티브 선택·끌어놓기·취소·출력의 동작이 [파일 작업대 사양](../../docs/specs/pages/file-workbench.md)과 일치한다.
- [ ] Office 편집기에서 복원본이 열리고 CSV·Markdown 복원본이 원본과 바이트 단위로 일치한다.
- [ ] [벌크 작업대 사양](../../docs/specs/flows/bulk-workbench.md)의 네이티브 선택, 진행 제어와 복원이 동작한다.

## 체크포인트

- [ ] CP-01 파일 선택, Finder 끌어놓기, 취소와 덮어쓰기 방지를 확인한다
- [ ] CP-02 파일 5종의 왕복 결과를 비교하고 Office 파일을 편집기에서 연다
- [ ] CP-03 최소 창과 다크 모드 및 키보드 조작을 확인한다
- [ ] CP-04 벌크 폴더 선택과 드롭, 진행 제어, manifest 복원을 확인한다

## 재개 메모

- Rust와 사이드카에서 실제 파일을 처리했고 화면 상태는 jsdom으로 확인했다. Native UI와 편집기 확인을 남겼다.
