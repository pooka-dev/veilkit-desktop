---
id: "261204_003_release-license-notices"
date: "2026-12-04"
task: "외부 배포 전 설치본의 라이선스 고지와 이전 설치 잔여 파일 정리"
epic: "misc"
status: pending
related-code: [scripts/stage-sidecar.mjs, scripts/stage-tesseract.mjs, src-tauri/tauri.windows.conf.json, src-tauri/tauri.conf.json, THIRD_PARTY_NOTICES.md]
spec: pending
adr: pending
review: pending
links: [agent-work/misc/done/261203_003_tesseract-gpl-source.md, agent-work/misc/done/261204_001_dependency-license-gate.md, docs/adr/0014-source-built-tesseract.md, docs/adr/0015-dependency-license-gate.md]
---

# 외부 배포 전 설치본의 라이선스 고지와 이전 설치 잔여 파일 정리

## 목표

`261203_003`과 `261204_001`의 독립 리뷰에서 넘어온 항목이다. Windows·macOS 설치본을 외부에 배포하기 전에 정리한다.

## 범위

- **허용 라이선스 고지 모으기.** 설치본에 아직 고지가 없는 것이 있다.
  - npm 패키지와 Rust 크레이트
  - CPython에 포함된 OpenSSL·SQLite 같은 라이브러리
  - 앱 웹 자산의 글꼴 Inter, Bricolage Grotesque, Geist Mono(OFL-1.1). woff2 16개가 들어가지만 OFL 전문은 설치본에 없다. OFL은 글꼴과 함께 라이선스를 배포하라고 요구한다.
  - pooka에서 옮긴 디자인 토큰과 버튼(MIT). 고지는 저장소의 `THIRD_PARTY_NOTICES.md`에만 있고, 이 파일은 설치본에 들어가지 않는다.
  - veilkit 0.2.0의 `_lexicons/en_financial.tsv`에 든 APRA(CC BY 4.0)와 OSFI(Open Government Licence – Canada) 기관명. 휠 메타데이터는 `MIT`만 적고, 출처 표시는 휠 안 `SOURCES.json`에만 있다. veilkit-oss는 다음 버전부터 `MIT AND CC-BY-4.0 AND OGL-Canada-2.0`과 데이터 고지 파일을 낸다(`261204_005`). 그 버전으로 올리면 허용 목록에 두 식별자를 더할지 정하고 `packages.json`을 다시 감사한다.
    - `packages.json`의 veilkit `license`를 `MIT AND CC-BY-4.0 AND OGL-Canada-2.0`으로 정확히 바꾼다. `pythonProblems`가 `License-Expression`을 문자열로 비교한다.
    - `allowedLicenses`는 npm·Cargo에도 적용된다. CC-BY-4.0을 전역에 더하면 CC-BY npm 패키지(caniuse-lite 등)도 고지 확인 없이 통과한다. `licenseRefs`처럼 Python 감사 파일에만 적용할지 정한다. 지금 `licenseRefs`는 `LicenseRef-` id만 받으므로, 그렇게 하려면 `license-audit.mjs`를 고쳐야 한다.
  - MPL-2.0 의존성의 소스 안내(option-ext). pip와 certifi는 `261204_004`에서 설치본에서 뺐다.
  - macOS 설치본의 lxml `dist-info/licenses/LICENSES.txt`에는 "Binary wheels" 문단이 있다. 공식 휠이 zlib, iconv(LGPL 2.1), libxml2, libxslt, libexslt를 함께 담는다는 설명이다. 소스 빌드한 lxml(`261204_002`)에는 해당하지 않으므로, 고지에서 이 문단을 어떻게 설명할지 정한다.
  - 이 고지들을 설치본에 함께 넣는다.
  - NSIS 설치 프로그램 자체(stub, 플러그인, `nsis_tauri_utils`)의 라이선스와 고지 필요 여부를 확인한다. 의존성 검사 대상이 아니다.
- **LibTIFF LZW 광고 조항(BSD-4.3TAHOE).** UC는 1999년에 광고 조항을 철회했다. 이 철회가 LibTIFF LZW 코드에도 적용되는지 정한다. 적용되지 않으면 Windows 설치본을 알리는 릴리스 자료에 UC Berkeley 출처 문구를 넣는다.
- **이전 시험판 위 재설치 잔여 파일.** 이전 0.1.0 시험판(`261203_001`·`261203_002` 빌드) 위에 새 설치본을 같은 버전으로 설치하면 문제가 생긴다. NSIS의 재설치 화면이 기본값으로 이전 제거를 건너뛰고, `/S` 설치도 같다.
  - `sidecar\tesseract`에 남는 것: GPL·LGPL DLL(libjbig-0.dll, libiconv-2.dll, GCC 런타임), 옛 라이선스 폴더
  - `sidecar\python\Lib\ensurepip`에 남는 것: `_bundled\pip-25.0.1-py3-none-any.whl`과 그 안의 certifi(MPL-2.0). `261204_004` 이전 빌드는 `site-packages`만 빼고 복사했다.
  - 이 파일들은 새 제거 프로그램의 목록에도 없다.
  - 대응 방법: 설치 전 훅으로 `sidecar`를 지운다, 버전을 올린다, 또는 먼저 제거하라고 안내한다. 셋 중 하나를 정한다.

## Acceptance

- [ ] 설치본에 동봉한 모든 의존성의 고지가 설치본 안에 있다.
- [ ] BSD-4.3TAHOE 광고 조항의 처리 방법이 기록되고 릴리스 자료에 반영된다.
- [ ] 이전 0.1.0 시험판 위에 설치해도 `sidecar\tesseract`의 이전 DLL과 라이선스 폴더, `sidecar\python\Lib\ensurepip`이 남지 않는다.

## 체크포인트

- [ ] CP-01 담당자가 광고 조항과 재설치 처리 방법을 정한다

## 재개 메모

착수 전이다. 2026-12-04 독립 리뷰의 근거는 `261203_003`과 `261204_001`의 예외 케이스에 있다.
