---
id: "261203_002_tesseract-third-party-notices"
date: "2026-12-03"
task: "Windows 설치본에 동봉하는 Tesseract 서드파티 DLL 고지 보완"
epic: "misc"
status: done
completed-at: "2026-12-03"
related-code: [scripts/stage-sidecar.mjs, scripts/stage-tesseract.mjs, scripts/stage-tesseract.test.mjs, scripts/build-windows.ps1, third_party/tesseract-windows/components.json, .gitattributes, THIRD_PARTY_NOTICES.md, README.md, package.json]
spec: "none: 앱 화면과 사이드카 동작 변경 없음, 설치본 구성은 README와 THIRD_PARTY_NOTICES.md에 기록"
adr: "docs/adr/0013-audited-tesseract-bundle.md"
review: "passed (2026-12-03, rounds 3)"
links: [agent-work/misc/done/261203_001_windows-clean-install.md, agent-work/misc/done/261203_003_tesseract-gpl-source.md]
---

# Windows 설치본에 동봉하는 Tesseract 서드파티 DLL 고지 보완

## 목표

Windows 설치본을 외부에 배포하기 전에, Tesseract와 함께 동봉하는 서드파티 DLL의 라이선스 고지를 설치본에 포함한다.

## 범위

UB Mannheim Tesseract 5.4.0 배포본은 `doc\LICENSE`(Tesseract 자체)만 제공한다. 그런데 설치본에는 DLL 51개가 함께 들어간다. 여기에는 LGPL인 glib·gio·gobject·pango·cairo·fribidi·libiconv·libintl·libthai·libdatrie와 OpenSSL(libcrypto-3), ICU, libgcc·libstdc++ 등이 포함된다. DLL별 출처와 라이선스를 확인하고, 고지 파일을 수집해 설치본에 넣는다. 동봉 DLL을 줄일 수 있는지도 검토한다. 독립 리뷰 `261203_001`의 major 지적에서 이월한 작업이다.

## Acceptance

- [x] 설치본의 `sidecar\tesseract`에 동봉한 모든 DLL의 라이선스 고지가 들어 있다.
- [x] `THIRD_PARTY_NOTICES.md`가 Windows 설치본의 Tesseract 구성요소를 안내한다.

## 체크포인트

- [x] CP-01 동봉 DLL 목록과 라이선스를 확인한다
  - 근거: `tesseract.exe`의 PE import를 따라가면 DLL 51개 중 26개만 쓴다. 나머지 25개(pango·cairo·glib·gio·gobject·gmodule·ICU·fribidi·harfbuzz·freetype·fontconfig·libthai·libdatrie·libintl·pcre2·pixman·graphite2·brotli·ffi)는 학습 도구용이다. 26개와 `tesseract.exe`, 한영 데이터만 둔 폴더를 System32와 Windows 폴더만 `PATH`에 두고 실행했다. `--list-langs`는 eng·kor를 표시했고, PNG·JPEG·TIFF·WebP 합성 이미지 OCR 결과가 모두 "Synthetic OCR check 2026"이었다. 버전은 `tesseract --version`, 파일 버전 정보, 내장 문자열(`libjpeg-turbo version 3.0.3`, `OpenSSL 3.3.1`, `expat_2.6.2` 등), PE 빌드 날짜와 MSYS2 릴리스 날짜를 맞춰 확인했다. GCC 문자열로 보아 `tesseract.exe`와 `libtesseract-5.dll`만 UB Mannheim 빌드이고, Leptonica를 포함한 나머지 DLL은 MSYS2 mingw-w64 빌드다. 구성요소 24개(언어 데이터 포함)의 라이선스 원문과 NOTICE, 소스 파일 머리말의 고지는 해당 버전 태그나 릴리스 tarball에서 받았다. 설치본의 `doc\LICENSE`는 Tesseract 5.4.0 태그의 `LICENSE`와 같았다. 고지와 별도로 소스 제공 의무를 지우는 구성요소는 JBIG-KIT 2.1(GPL-2.0 이상)과 GNU libiconv 1.17(LGPL-2.1 이상)이다. `tesseract.exe` 프로세스 전체를 결합 저작물로 보면 의무가 동봉 구성요소 전체로 넓어질 수 있으므로, 범위는 `261203_003`에서 판단한다.
- [x] CP-02 고지 파일 수집과 배치를 빌드에 반영한다
  - 근거: `third_party/tesseract-windows/components.json`에 구성요소 24개와 파일 29개(`tesseract.exe`, DLL 26개, 한영 데이터 2개)의 SHA-256을 두었다. `licenses/`에는 원문 31개를 두었다. `scripts/stage-tesseract.mjs`가 목록의 파일만 복사하고 복사본의 해시를 확인한 뒤, 원문과 `THIRD_PARTY_NOTICES.txt`를 만든다. `powershell -File scripts/build-windows.ps1`는 종료 코드 0으로 끝났다(Veilkit_0.1.0_x64-setup.exe 52.35 MiB, SHA256 C27842219E617D9C0788D748D14C89DF0ECD3BB86FD922E869668F4CD56FA1D2). 생성된 `installer.nsi`의 `sidecar\tesseract` 항목은 61개다(DLL 26개, `tesseract.exe`, 한영 데이터 2개, 원문 31개, 목록 1개). pango·cairo·ICU·glib는 없다. 스테이징 폴더 파일 29개의 해시가 모두 목록과 같았다. SystemRoot와 System32·Windows `PATH`만 둔 채 PNG·JPEG·TIFF·WebP 합성 이미지 OCR이 모두 "Synthetic OCR check 2026"이었다. 이전 라운드에서 DLL 하나를 뺀 폴더는 0xC0000135로 실패했고, 동봉본으로 실행한 사이드카 `media.recognize` 결과는 전체 설치본과 같았다. `npm test`는 화면 테스트 34개와 스크립트 테스트 5개가 통과했고, `git diff --check`는 오류가 없다.

## 최종 사양

- Windows NSIS 설치본의 `sidecar\tesseract`에는 다음 파일만 들어간다.
  - `tesseract.exe`와 이 실행 파일이 불러오는 DLL 26개
  - `tessdata\kor.traineddata`, `tessdata\eng.traineddata`
  - `licenses\`(원문 31개)와 `THIRD_PARTY_NOTICES.txt`
- 빌드는 `third_party/tesseract-windows/components.json`에 적힌 파일 29개만 복사한다. 원본이 없거나, 복사본의 SHA-256이 목록과 다르거나, 고지 원문이 빠지면 멈춘다.
- 복사가 끝나면 SystemRoot와 System32·Windows만 `PATH`에 둔 채 `--list-langs`를 실행한다. kor·eng가 나와야 통과한다.
- `THIRD_PARTY_NOTICES.txt`는 구성요소마다 다음을 CRLF 줄바꿈으로 적는다.
  - 이름, 버전, 라이선스
  - 필요한 경우 표기 문장(libjpeg-turbo의 IJG 문장)
  - 파일, 원문 경로, 소스 위치
- 저장소의 `THIRD_PARTY_NOTICES.md`는 같은 구성요소를 표로 안내한다. 소스 제공 범위가 아직 정해지지 않았다는 점도 적는다.
- 앱 화면과 사이드카 동작은 바뀌지 않는다. 사이드카는 동봉한 `tesseract.exe`를 별도 프로세스로 실행한다.

## 예외 케이스

- **1라운드 지적 8건(major 2건, minor 6건): 모두 수용해 고쳤다.**
  - LERC `NOTICE` 추가, IJG 표기 문장 추가
  - libarchive compress 필터의 UC Regents 고지 추가
  - Leptonica 빌드 출처, GPL 범위 서술 수정
  - 언어 데이터 해시 고정, 원문을 공백 검사에서 제외, 빌드 스크립트 주석 수정
  - 리뷰어가 선택 사항으로 제안한 복사본 해시 확인도 넣었다.
- **3라운드: 새 지적이 없었다.** 1~3라운드의 지적이 모두 해결됐다.
- **2라운드 minor 2건: 수용했다.**
  - CP-01 근거의 구성요소 수와 소스 의무 서술을 고쳤다.
  - 원본이 없고 이전 실행의 복사본만 남은 경우의 테스트를 추가했다. 원본 존재 검사를 뺀 코드에서는 이 테스트만 실패한다.
- **GPL·LGPL 소스 제공 범위와 방식: `261203_003`으로 이월했다.** 법적 판단이 필요하고, 외부 배포 전에 해결해야 한다.
- **같은 버전 재설치: 확인하지 않았다.** 이전 내부 빌드 위에 같은 버전(0.1.0)을 다시 설치하면, 설치본의 재설치 화면이 기본값으로 이전 파일을 남긴다(독립 리뷰 확인). 그러면 뺀 DLL 25개와 `doc\LICENSE`가 남는다. 사이드카는 동봉 폴더에서 `tesseract.exe`만 실행하므로 동작은 같다. 외부 배포 전에 버전을 올리거나, 이전 빌드 위에 설치해 `sidecar\tesseract`를 확인한다.
- **winpthreads 버전:** "12.0.0"은 MSYS2 git 스냅샷 패키지를 기준으로 한 근삿값이다.
- **빌드 EPERM 실패:** 빌드 한 번이 `.sidecar-stage-*`를 `.sidecar-bundle`로 옮기다 EPERM으로 실패했고, 다시 실행하자 통과했다. Windows의 일시적 파일 잠금으로 보이며 이번 범위에서 고치지 않았다.
- **다른 배포본:** `-TesseractRoot`로 다른 배포본이나 다른 언어 데이터(tessdata_best 등)를 넘기면 빌드가 멈춘다. 의도한 동작이다.

## 결정

[ADR 0013](../../../docs/adr/0013-audited-tesseract-bundle.md)에 기록했다. 감사한 실행 파일과 DLL만 동봉하고, 파일 해시와 라이선스 원문을 저장소에 고정한다. 앱 화면과 사이드카 계약이 바뀌지 않아 현재 사양은 갱신하지 않았다.

## 검증

- `node --test "scripts/*.test.mjs"`: 5개 통과
- `npm test`: 화면 테스트 34개와 스크립트 테스트 5개 통과
- `git diff --check`: 오류 없음
- `powershell -File scripts/build-windows.ps1`: 종료 코드 0
  - Veilkit_0.1.0_x64-setup.exe, 52.35 MiB, SHA256 C27842219E617D9C0788D748D14C89DF0ECD3BB86FD922E869668F4CD56FA1D2
  - `installer.nsi`의 `sidecar\tesseract` 항목 61개가 스테이징 폴더, 그리고 `components.json`으로 만든 집합과 같다.
- 스테이징 결과
  - 해시 29개가 모두 목록과 같다.
  - 새로 스테이징한 결과가 빌드한 `.sidecar-bundle\tesseract`와 바이트 단위로 같다.
  - 시스템 폴더만 둔 `PATH`에서 PNG·JPEG·TIFF·WebP 합성 이미지 OCR이 모두 정상이다.
- 확인하지 못한 항목
  - 설치본 자체를 풀어 본 파일 목록. 7-Zip이 없어 makensis 입력인 `installer.nsi`로 확인했다.
  - 같은 버전 재설치
  - 개발 도구가 없는 PC에서의 실행. 수동 작업 `261201_005`의 Windows Sandbox 점검으로 남아 있다.

## 재개 메모

완료. 남은 일은 후속 작업 `261203_003`(GPL·LGPL 소스 제공 범위와 방식)과 수동 작업 `261201_005`(Windows Sandbox 점검)에서 다룬다.
