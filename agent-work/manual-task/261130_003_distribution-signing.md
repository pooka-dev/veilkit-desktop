---
id: "261130_003_distribution-signing"
date: "2026-11-30"
task: "외부 배포용 macOS 서명과 공증"
status: pending
owner: "릴리스 관리자"
related-code: [src-tauri/tauri.bundle.conf.json]
links: [agent-work/2611-veilkit-desktop/progress/261128_007_packaging.md, docs/adr/0005-bundled-python.md]
---

# 외부 배포용 macOS 서명과 공증

## 필요한 권한

승인된 Apple Developer 배포 계정, Developer ID Application 인증서, 공증 자격 증명, 서명할 릴리스 후보.

## 절차

1. 외부 배포가 승인되면 프로젝트의 Apple Developer 환경에서 배포 후보와 동봉 실행 코드를 서명하고 공증한다.
2. 공증 결과를 번들에 첨부한 뒤 별도 macOS 환경에서 서명과 앱 실행을 확인한다. 자격 증명은 작업 기록에 적지 않는다.

## 완료 조건

- [ ] 배포용 앱과 설치본의 서명·공증 검증이 통과한다.

## 체크포인트

- [ ] CP-01 배포 후보를 Developer ID로 서명하고 공증한다
- [ ] CP-02 서명·공증과 설치를 별도 환경에서 확인한다

## 재개 메모

- 로컬 빌드는 임시 서명을 쓴다. 배포 승인과 Apple Developer 자격 증명이 준비되면 시작한다.
