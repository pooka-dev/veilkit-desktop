---
id: "261201_003_vision-review"
date: "2026-12-01"
task: "macOS Vision OCR와 가림 영역 검토"
epic: "misc"
status: done
completed-at: "2026-12-01"
related-code: [native/vision-ocr.swift, app/src/features/files/, sidecar/src/veilkit_sidecar/, src-tauri/src/files.rs]
spec: [docs/specs/pages/media-review.md]
adr: "0010"
review: "passed (2026-12-01, rounds 2)"
links: []
---

# macOS Vision OCR와 가림 영역 검토

## 목표와 범위

단일 파일 작업대에서 PNG와 PDF를 페이지별로 살펴보고 Vision이 찾은 영역을 확인·수정해 가린다. 기존 VeilKit 복원과 네이티브 파일 접근 경계를 재사용한다. Canvas 배경 채움과 표시용 텍스트 치환은 운영 정확도와 경계 관점에서 검토한다.

## Acceptance

- [x] Vision 워커를 앱 번들 및 개발에서 실행할 수 있다.
- [x] 사용자가 미리보기에서 후보를 제거하고 수동 영역을 추가·수정할 수 있다.
- [x] 선택과 원본을 대조한 후 검토 영역으로만 가리고 복원한다.
- [x] Canvas 치환 판단과 검증 결과를 문서에 기록한다.

## 체크포인트

- [x] CP-01 워커·신뢰 경계·가림 및 복원 연결
  - 근거: 서명된 번들의 Python과 실제 Swift 워커로 합성 한영 PNG 및 2페이지 PDF를 검토하고 바이트 단위로 복원했다. 변조 해시와 미확인 페이지 거절을 테스트했다.
- [x] CP-02 파일 작업대에서 영역 검토
  - 근거: Chromium에서 실제 번들 OCR 응답을 연결해 확대, 경계 적용, 페이지 확인, 수정 좌표의 저장 요청을 검증했다.
- [x] CP-03 검증 및 독립 리뷰
  - 근거: 앱 32건, 사이드카 52건, Rust 22건(실제 키체인 1건 제외), 타입 검사·Ruff·fmt·Clippy 및 서명된 .app 빌드 통과. 독립 재검토 통과.

## 최종 사양

PNG·PDF 검토 화면은 Vision 후보를 제공한다. 페이지와 후보를 확대하고 사각형을 추가, 수정, 제거한 뒤 승인한 영역을 가린다. 저장된 결과의 키셋으로 원본 파일을 정확히 복원한다. [가림 영역 검토](../../../docs/specs/pages/media-review.md)

## 예외 케이스

OCR 실패나 후보 한도 초과 시 수동 미리보기를 유지한다. 원본 해시 불일치, PDF 전체 렌더링 한도 초과, 미검토 페이지는 저장 전 거절한다. 공유 경계에서 PNG 출력이 16 MiB를 넘으면 원본의 암호화 키셋을 생성하기 전에 멈춘다.

## 결정

작업별 Swift Vision 인식기와 기존 VeilKit 탐지·가림·복원을 연결했다. Canvas 배경과 안전한 표시용 문자 치환의 선행 평가를 ADR에 기록했다. [ADR 0010](../../../docs/adr/0010-native-vision-ocr.md)

## 검증

- macOS 26.5.2, Apple Silicon, Swift 워커 빌드 대상 macOS 13.0. `npm run stage:vision`, `npm run build -- --bundles app` 및 `codesign --verify --deep --strict` 통과.
- 실제 번들 OCR은 이름·전화번호·이메일·주소 후보를 반환했다. PNG와 2페이지 PDF 가림본에서 원본을 복원했다. 회전 PDF에서 출력 픽셀 위치도 검증했다.
- `npm test` 32개, Python unittest 52개, Rust 22개 통과. 실제 키체인 검사는 기본 스위트에서 제외됐다.
- 브라우저 화면과 저장 요청은 합성 입력과 모의 Tauri IPC로 확인했다. 캡처는 `/tmp/veilkit-vision-region-review.png`에 있다. 실제 WKWebView에서 파일 선택·포인터 조작하는 흐름과 macOS 13 장비 확인은 별도다.
