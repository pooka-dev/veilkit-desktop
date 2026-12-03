---
id: "261203_002_tesseract-third-party-notices"
date: "2026-12-03"
task: "Windows 설치본에 동봉하는 Tesseract 서드파티 DLL 고지 보완"
epic: "misc"
status: pending
related-code: [scripts/stage-sidecar.mjs, THIRD_PARTY_NOTICES.md]
spec: []
adr: pending
review: pending
links: [agent-work/misc/progress/261203_001_windows-clean-install.md]
---

# Windows 설치본에 동봉하는 Tesseract 서드파티 DLL 고지 보완

## 목표

Windows 설치본을 외부에 배포하기 전에, Tesseract와 함께 동봉하는 서드파티 DLL의 라이선스 고지를 설치본에 포함한다.

## 범위

UB Mannheim Tesseract 5.4.0 배포본은 `doc\LICENSE`(Tesseract 자체)만 제공한다. 그런데 설치본에는 DLL 51개가 함께 들어간다. 여기에는 LGPL인 glib·gio·gobject·pango·cairo·fribidi·libiconv·libintl·libthai·libdatrie와 OpenSSL(libcrypto-3), ICU, libgcc·libstdc++ 등이 포함된다. DLL별 출처와 라이선스를 확인하고, 고지 파일을 수집해 설치본에 넣는다. 동봉 DLL을 줄일 수 있는지도 검토한다. 독립 리뷰 `261203_001`의 major 지적에서 이월한 작업이다.

## Acceptance

- [ ] 설치본의 `sidecar\tesseract`에 동봉한 모든 DLL의 라이선스 고지가 들어 있다.
- [ ] `THIRD_PARTY_NOTICES.md`가 Windows 설치본의 Tesseract 구성요소를 안내한다.

## 체크포인트

- [ ] CP-01 동봉 DLL 목록과 라이선스를 확인한다
- [ ] CP-02 고지 파일 수집과 배치를 빌드에 반영한다

## 재개 메모

착수 전. 현재 Windows 설치본은 시험용이며, README에 외부 배포 전에 고지를 보완해야 한다고 적어 두었다.
