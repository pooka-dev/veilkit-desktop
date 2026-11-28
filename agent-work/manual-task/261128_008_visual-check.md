---
id: "261128_008_visual-check"
date: "2026-11-28"
task: "텍스트 작업대와 키체인 첫 실행을 실제 앱 창에서 확인"
status: pending
owner: "저장소 관리자"
related-code: [app/src/, src-tauri/src/keystore.rs]
links: [agent-work/2611-veilkit-desktop/progress/261128_001_scaffold.md, agent-work/2611-veilkit-desktop/progress/261128_002_keyset-store.md, agent-work/2611-veilkit-desktop/progress/261128_003_text-mask.md, agent-work/2611-veilkit-desktop/progress/261128_004_text-restore.md]
---

# 텍스트 작업대와 키체인 첫 실행을 실제 앱 창에서 확인

자동 검증은 jsdom 화면 테스트, 실제 사이드카, 개발 앱 실행(프로필과 저장소 생성)까지 확인했다. 에이전트 환경에는 화면 캡처와 입력 자동화 권한이 없어 실제 WKWebView 창의 모습, 키체인 확인 창은 사람이 확인한다.

## 필요한 권한

macOS 로그인 사용자. 키체인 항목 생성·조회 허용.

## 절차

1. [README 준비](../../README.md#준비) 후 `npm run dev`로 실행한다. 키체인 확인 창이 뜨면 허용한다.
2. 상단 상태 표시가 `veilkit 0.1.0 · 준비됨`인지 본다.
3. **합성 샘플** → 8개 종류의 색 밑줄과 `탐지 9건`을 본다. **가리기**(⌘↵) → 칩 출력, 키셋 ID, `복원하면 원문과 정확히 일치합니다`를 본다.
4. **원문 토큰** 보기로 바꾸고, 출력 일부를 마우스로 선택해 복사한 뒤 다른 앱에 붙여 원문 토큰 문자열인지 본다.
5. **복원으로 보내기** → 원문 복원과 `저장소에 있음`을 본다. 입력 끝에 괄호 하나를 지워 깨진 토큰 경고를 본다.
6. 창 폭을 최소(880px)로 줄여 입력·출력이 위아래로 놓이는지, 다크 모드에서 색과 대비가 읽히는지 본다.
7. 앱을 종료하고 다시 `npm run dev` → 3에서 복사한 가린 텍스트를 복원 화면에 붙여 원문이 나오는지 본다 (키체인 키 재사용).

## 완료 조건

- [ ] 1–7의 결과가 [텍스트 작업대 사양](../../docs/specs/pages/text-workbench.md)과 일치한다.
- [ ] 키체인 접근 앱에 `io.github.pooka-dev.veilkit-desktop` 항목(계정 `keyset-store-key`)이 생겼다.

## 체크포인트

- [ ] CP-01 첫 실행 상태 표시와 키체인 항목을 확인한다
- [ ] CP-02 가리기·복원·깨진 토큰 경고를 확인한다
- [ ] CP-03 좁은 창과 다크 모드를 확인한다
- [ ] CP-04 재실행 후 이전 키셋 복원을 확인한다

## 재개 메모

- 2026-11-28 등록. 실제 개인정보 대신 합성 샘플만 사용한다. 스크린샷을 남길 때는 다른 창이 찍히지 않게 창만 캡처한다(⇧⌘4 → 스페이스).
