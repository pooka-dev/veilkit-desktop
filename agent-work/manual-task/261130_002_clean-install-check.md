---
id: "261130_002_clean-install-check"
date: "2026-11-30"
task: "개발 도구 없는 macOS에서 설치와 왕복 확인"
status: pending
owner: "저장소 관리자"
related-code: [scripts/stage-sidecar.mjs, src-tauri/tauri.bundle.conf.json]
links: [agent-work/2611-veilkit-desktop/done/261128_007_packaging.md, docs/specs/pages/text-workbench.md]
---

# 개발 도구 없는 macOS에서 설치와 왕복 확인

## 필요한 권한

Homebrew, uv, Rust, 개발 소스가 없는 Apple Silicon macOS 13 이상 환경과 잠금 해제된 테스트 키체인.

## 절차

1. 로컬 검증용 `.dmg`를 테스트 환경으로 옮긴다. 시스템의 정상적인 승인 절차를 거쳐 앱을 설치하고 연다.
2. 앱에서 준비 상태를 확인한다. 세션 사전에 합성 단어를 넣고 이메일과 함께 가린 뒤 복원한다. Markdown 또는 CSV 합성 파일도 가리고 복원한다.
3. 앱을 종료하고 다시 연다. 세션 사전이 비어 있고 이전 가림 결과가 같은 키셋으로 복원되는지 확인한다.

## 완료 조건

- [ ] 개발 도구와 소스 없이 설치·첫 실행·사전 단어를 포함한 텍스트와 파일의 왕복·재실행 복원이 완료된다.

## 체크포인트

- [ ] CP-01 DMG 설치와 첫 실행을 확인한다
- [ ] CP-02 세션 사전을 적용한 합성 텍스트와 파일의 가리기·복원, 재실행 후 사전 초기화와 복원을 확인한다

## 재개 메모

- 현재 개발 Mac에서 이동한 앱의 격리 Python과 동봉 테스트를 확인했다. 분리된 macOS 설치 환경에서 창과 키체인을 확인한다.
