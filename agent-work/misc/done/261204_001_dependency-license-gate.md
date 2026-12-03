---
id: "261204_001_dependency-license-gate"
date: "2026-12-04"
task: "설치본에 들어가는 npm·Cargo·Python 의존성의 GPL·LGPL 검사"
epic: "misc"
status: done
completed-at: "2026-12-04"
related-code: [scripts/license-audit.mjs, scripts/license-audit.test.mjs, scripts/stage-sidecar.mjs, scripts/stage-tesseract.mjs, third_party/sidecar-python/packages.json, third_party/tesseract-windows/components.json, THIRD_PARTY_NOTICES.md, README.md]
spec: "none: 앱 화면과 사이드카 계약 변경 없음, 빌드 중단 조건은 README와 THIRD_PARTY_NOTICES.md에 기록"
adr: "docs/adr/0015-dependency-license-gate.md"
review: "passed (2026-12-04, rounds 3)"
links: [agent-work/misc/done/261203_003_tesseract-gpl-source.md, agent-work/misc/progress/261204_002_macos-lxml-libiconv.md, agent-work/misc/pending/261204_003_release-license-notices.md, docs/adr/0014-source-built-tesseract.md]
---

# 설치본에 들어가는 npm·Cargo·Python 의존성의 GPL·LGPL 검사

## 목표

2026-12-03에 담당자는 GPL·LGPL을 쓰지 않는 구성으로 모두 바꾸기로 정했고, 2026-12-04에 Tesseract 밖의 의존성도 확인하라고 요청했다. 설치본에 들어가는 의존성 중 GPL·LGPL 없이 쓸 수 없는 것이 있는지 확인한다. 이후 의존성이 바뀌어도 빌드가 그런 의존성을 막게 한다.

## 범위

- npm: `package-lock.json`의 모든 패키지. Tailwind와 Vite 같은 빌드 도구가 웹 자산에 코드를 넣으므로 개발 의존성도 포함한다. 이 저장소의 루트·워크스페이스·링크 항목만 제외한다.
- Cargo: `src-tauri` 앱과 `native/windows-ocr` 워커에 링크되거나 빌드 때 쓰이는 크레이트. 워크스페이스 멤버만 제외한다.
- Python: 동봉한 CPython 런타임과 사이드카 패키지, 휠에 함께 든 네이티브 라이브러리와 vendored 코드. Windows(`media` extra)와 macOS(`files` extra)를 모두 본다.
- Tesseract는 `261203_003`이 다룬다. 구성요소 라이선스 확인에는 이 작업의 검사 함수를 쓴다.
- macOS lxml의 교체는 담당자 결정이 필요해 `261204_002`로 넘긴다.
- 허용 라이선스 고지를 설치본에 모으는 일은 범위 밖이다. `261204_003`에서 다룬다.

## Acceptance

- [x] npm·Cargo·Python 의존성의 라이선스를 감사해, GPL·LGPL 없이 쓸 수 없는 구성요소를 모두 찾았다.
- [x] 빌드는 GPL·LGPL 없이 쓸 수 없는 의존성, 라이선스를 읽을 수 없는 의존성, 감사하지 않은 Python 패키지가 들어오면 멈춘다.
- [x] Windows 설치본은 이 검사를 통과한다.
- [x] ADR, `THIRD_PARTY_NOTICES.md`, README가 검사와 남은 문제를 안내한다.

## 체크포인트

- [x] CP-01 의존성별 라이선스를 감사한다
  - 근거: npm 패키지 170개(실행 12개, devOptional 2개, 개발 156개)와 Rust 크레이트(Windows 앱 274개, Windows OCR 워커 23개, macOS 앱 269개)는 모두 허용 목록 안의 라이선스로 쓸 수 있다. 크레이트는 `cargo metadata --locked --filter-platform`의 일반·빌드 의존성 기준이다. `--all-features`와 `tauri build`가 넘기는 `--features tauri/custom-protocol`로도 크레이트 그래프가 같았다(Windows 275개, macOS 270개 노드). Python은 python-build-standalone 3.12.12(20260211) 런타임과 `uv export --extra media|files`로 받은 휠을 플랫폼별로 풀어 보았다. 근거는 `METADATA`, 라이선스 폴더, SBOM, 링크된 라이브러리, 바이너리 안의 라이브러리 문자열이다. Windows 묶음은 GPL·LGPL 없이 쓸 수 있다. FreeType(Pillow, PDFium)은 `FTL OR GPL-2.0-or-later`, cryptography의 크레이트 self_cell은 `Apache-2.0 OR GPL-2.0-only`라 GPL이 아닌 쪽을 쓴다. Pillow의 `_imagingft`에는 HarfBuzz·Raqm이, `_avif`에는 dav1d·libaom·libyuv가 정적으로 들어 있고, FriBiDi·libimagequant는 없다. macOS PBS 런타임의 readline은 시스템 libedit을, `_dbm`은 시스템 ndbm을 쓰고, ncurses와 zlib도 시스템 라이브러리다. macOS lxml 6.2.0 universal2 휠은 GNU libiconv(LGPL-2.1 이상)를 정적으로 링크한다(휠의 `licenses/LICENSES.txt`, `etree.so`의 `libiconv_open`). MPL-2.0은 option-ext(앱에 링크), cssparser·cssparser-macros·selectors·dtoa-short(Tauri 매크로가 빌드 때만 사용, `cargo tree -e normal,no-proc-macro`에 없음), pip가 vendored한 certifi, 개발 도구 lightningcss다. 결과는 `third_party/sidecar-python/packages.json`에 기록했다.
- [x] CP-02 검사를 구현하고 빌드에 연결한다
  - 근거: `scripts/license-audit.mjs`의 `evaluateLicense`가 SPDX 식(`AND`, `OR`, `WITH`, 괄호, `/`)을 읽고, 식별자를 `allowedLicenses`, `WITH` 예외를 `allowedExceptions`와 대조한다. 목록에 있는 라이선스만으로 된 선택지가 있어야 통과한다. GPL 계열이 아닌 미등록 식별자는 `unknown`으로 보고하고 막는다. `LicenseRef-` 식별자는 감사 파일의 `licenseRefs`에 정의된 것만 그 파일 안에서 통과한다. `scripts/stage-sidecar.mjs`는 빌드 전에 npm·Cargo를, 동봉 직전에 Python 런타임(인터프리터가 보고한 버전, uv 설치 루트의 `BUILD`)과 패키지를 검사하고, 통과하면 로그에 한 줄씩 남긴다. `node --test "scripts/*.test.mjs"`: license-audit 테스트 7개를 포함해 20개 통과. 1·2차 리뷰 수정 뒤 구현을 바꾼 변형 검사 13건과 LicenseRef 범위 변형 4건(접두어 검사 제거, 정의 무시, Python 정의 고정, Tesseract 정의 무시)에서 매번 테스트가 실패했다. `npm test`: 화면 테스트 34개와 스크립트 테스트 20개 통과. `npm run check` 통과.
- [x] CP-03 Windows 전체 빌드에서 검사를 확인한다
  - 근거: 2026-12-04 2차 리뷰 수정(LicenseRef 범위, rename 재시도) 뒤 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows.ps1` 종료 코드 0. 빌드 로그 28행 "npm packages and Rust crates carry only audited licenses", 152행 "The Python runtime and packages match the license audit". Veilkit_0.1.0_x64-setup.exe 29.28 MiB, SHA256 F0DD3BAD7F848E53D5C715B2DCDE2ED72D567230446CF772CB7FD5BD4E576717. 수정 파일의 마지막 시각(`packages.json` 00:58:28)이 이 빌드의 npm ci(00:59:09), 번들 게시(00:59:30), `installer.nsi`(01:00:42), 설치본(01:01:28)보다 앞선다. 설치본의 `sidecar\python`에는 CPython `LICENSE.txt`와 외부 패키지의 `*.dist-info` 라이선스 파일이 들어 있다.
- [x] CP-04 문서를 갱신한다
  - 근거: [ADR 0015](../../../docs/adr/0015-dependency-license-gate.md)를 추가하고 인덱스에 등록했다. 허용 목록, 개발 의존성 포함, Cargo 멤버 제외, Python 버전·`BUILD` 검사, `licenseRefs` 범위, MPL-2.0 판단, 대안과 후속 작업을 적었다. `THIRD_PARTY_NOTICES.md`의 "Other bundled dependencies"와 README의 로컬 설치본 빌드 절을 갱신했다. `packages.json`의 `$comment`에 `licenseRefs`의 뜻을 적었다.

## 최종 사양

- `npm run build`의 `beforeBuildCommand`(`scripts/stage-sidecar.mjs`)는 스테이징 전에 다음을 검사한다. 하나라도 걸리면 목록을 출력하고 빌드를 멈춘다.
  - `package-lock.json`의 모든 패키지. 루트, 워크스페이스, 링크 항목만 건너뛰고 링크 대상은 자기 경로에서 검사한다.
  - `src-tauri`와 Windows의 `native/windows-ocr` 크레이트. 대상 플랫폼의 일반·빌드 의존성을 따라가고, 개발 의존성과 워크스페이스 멤버는 제외한다.
- Python 패키지를 설치한 뒤, 게시 전에 런타임과 패키지를 `third_party/sidecar-python/packages.json`과 비교한다.
  - 인터프리터 버전과 `BUILD`가 목록과 다르거나 `BUILD`가 없으면 멈춘다.
  - 설치된 배포판의 이름·버전이 다르거나, 목록에만 있거나, `License-Expression`이 목록과 다르면 멈춘다.
  - 런타임과 패키지, 함께 든 라이브러리의 라이선스가 허용 목록 밖이면 멈춘다.
- 라이선스 판단: 허용 목록(`allowedLicenses`, `allowedExceptions`)의 라이선스만으로 된 선택지가 있어야 한다. GPL·LGPL·AGPL은 목록에 없다. 빈 라이선스, 읽을 수 없는 식, 목록 밖 식별자는 멈춘다. `LicenseRef-`는 감사 파일이 `licenseRefs`에 정의한 것만 그 파일 안에서 통과한다.
- 통과하면 빌드 로그에 "npm packages and Rust crates carry only audited licenses"와 "The Python runtime and packages match the license audit"가 찍힌다.
- macOS 빌드는 lxml의 GNU libiconv 때문에 Python 검사에서 멈춘다(`261204_002`). 이후 담당자가 lxml을 시스템 라이브러리로 소스 빌드하기로 했고, `261204_002`에서 진행 중이다(Mac 미확인, [ADR 0016](../../../docs/adr/0016-macos-lxml-system-libraries.md)). 그 코드에서는 macOS 13의 libxml2·libxslt 버전을 기록하기 전까지 macOS 빌드가 Python 검사 전의 lxml SDK 버전 검사에서 멈춘다.
- 앱 화면과 사이드카 계약은 바뀌지 않는다.

## 예외 케이스

- **1차 리뷰 major 3건, minor 2건: 모두 수용해 고쳤다.**
  - `BUILD`가 없으면 런타임 검사를 건너뛰고, macOS에서는 항상 없음: `BUILD`를 uv 설치 루트(Windows `dirname(installed)`, macOS `dirname(dirname(installed))`)에서 읽고, 없으면 멈춘다. 런타임 버전은 동봉 인터프리터의 `platform.python_version()`으로 비교한다. 테스트가 `BUILD` 없음·다름을 확인한다.
  - SPDX 목록 밖의 철자(`UNLICENSED`, `LicenseRef-GPL-3.0`, `GNU-GPL-3.0`, `MIT,GPL-3.0`, `eCos-2.0`)와 잘못된 `WITH` 식이 통과함: 허용 목록 방식으로 바꿨다. 목록 밖 식별자와 예외는 `unknown`으로 막고, `WITH` 뒤 연산자·괄호는 읽기 오류로 막는다.
  - 개발 의존성 제외: Tailwind 생성 규칙과 Vite 도우미가 웹 자산에 들어가므로 개발 의존성도 검사한다. 현재 170개가 모두 통과한다.
  - `packages.json`이 실제 동봉물과 다름: Pillow의 HarfBuzz·Raqm·dav1d·libaom·libyuv, Windows Tix, 두 플랫폼의 ensurepip pip, macOS itcl·thread를 넣고, macOS ncurses·zlib를 뺐다. Pillow 설명을 바로잡았다.
  - 경로 크레이트와 npm 링크 대상을 저장소 코드로 간주: 워크스페이스 멤버와 루트·워크스페이스 항목만 건너뛴다. 멤버가 아닌 경로 크레이트와 링크 대상(`../vendor/x`)은 검사한다.
- **1차 리뷰 확인 필요 항목**
  - 통과 기록이 로그에 없음: 수용. 검사마다 통과 문구를 출력한다.
  - `tauri build`의 기능 플래그: `--all-features`와 `--features tauri/custom-protocol`로 `cargo metadata`를 다시 실행했다. 크레이트가 늘지 않았고 검사 결과도 같았다. Tauri CLI를 올리면 다시 확인한다.
  - NSIS stub·플러그인·`nsis_tauri_utils`는 이 검사의 대상이 아니다. `261204_003`의 범위에 넣었다.
  - macOS 실제 빌드: 이 Windows PC에서 확인할 수 없다. `261204_002`의 확인 항목으로 남긴다.
- **2차 리뷰 minor 2건: 모두 수용해 고쳤다.**
  - 작업 기록이 1차 리뷰 이전 상태: 범위, CP 근거, `links`, 이 절을 현재 코드와 빌드에 맞췄다.
  - 허용 목록의 `LicenseRef-Public-Domain`, `LicenseRef-Leptonica-encoding`이 npm·Cargo·Python 전체에 적용됨: 두 id를 허용 목록에서 뺐다. `packages.json`과 `components.json`이 각자 `licenseRefs`에 정의하고, 그 파일을 검사할 때만 통과한다. `licenseRefs`에 `LicenseRef-`가 아닌 id를 적어도 효력이 없다. 테스트가 정의 없이 막히는 경우, 정의로 통과하는 경우, GPL id를 정의해도 막히는 경우를 확인한다.
- **2차 리뷰 확인 필요 항목**
  - MPL-2.0 허용: 담당자의 "GPL·LGPL 배제" 결정 밖에서 구현자가 정한 정책이다. ADR 0015에 근거를 적었고, 담당자의 확인이 필요하다. MPL-2.0 소스 안내는 `261204_003`에서 다룬다.
  - 스테이징 폴더를 `.sidecar-bundle`로 옮길 때의 EPERM: `261203_003`에서 재시도로 고쳤다.
- **3차 리뷰: minor 1건을 수용해 고쳤다.** CP-03 근거의 경로 오타(`sidecar\python`)와 수정 시각 표현을 바로잡았다. 2차 지적 2건의 수정은 리뷰어가 합성 입력과 변형 검사로 다시 확인했다.
- **3차 리뷰 확인 필요 항목**
  - `licenseRefs`에 정의한 id는 GPL 계열 검사를 거치지 않는다. 예를 들어 `LicenseRef-GPL-3.0`을 정의하면 통과한다. 감사 파일은 사람이 원문을 읽고 쓰는 파일이므로 설계상 허용한다. ADR 0015에 정의를 더할 때도 원문을 읽고 판단한다고 적었다.
  - 설치본의 Tesseract `THIRD_PARTY_NOTICES.txt`는 `LicenseRef-Leptonica-encoding`의 정의문을 싣지 않는다. 같은 항목의 Notices가 가리키는 `licenses\leptonica\source-notices.txt`에 원문이 있다. 고지 형식은 `261204_003`에서 다룬다.
  - 런타임·런타임 bundled 검사에서만 정의를 빼는 변형은 테스트가 잡지 않는다. 이 경우 LicenseRef가 막히는 쪽이라 결함은 아니다.
- **크레이트와 npm 패키지 안의 다른 라이선스 코드**: 선언한 라이선스만 본다. Python만 휠 내용까지 감사한다(ADR 0015 Consequences).

## 결정

[ADR 0015](../../../docs/adr/0015-dependency-license-gate.md)에 기록했다. 의존성 라이선스를 허용 목록으로 검사하고, Python은 휠 내용까지 사람이 감사한 목록과 설치 결과를 비교한다. 앱 화면과 사이드카 계약이 바뀌지 않아 현재 사양은 갱신하지 않았다.

## 검증

- `node --test "scripts/*.test.mjs"`: 20개 통과
- `npm test`: 화면 테스트 34개와 스크립트 테스트 20개 통과
- `npm run check`: 통과
- 변형 검사: 리뷰 수정 뒤 13건, LicenseRef 범위 4건 모두 테스트가 잡았다.
- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows.ps1`: 종료 코드 0, 검사 통과 문구 두 줄, Veilkit_0.1.0_x64-setup.exe SHA256 F0DD3BAD…
- 확인하지 못한 항목
  - macOS 빌드. Apple Silicon에서 `npm run build`를 실행하면 Python 검사가 "GNU libiconv in python lxml 6.2.0 …" 한 건으로 멈춰야 한다(`261204_002`). 완료 당시의 기대이며, 지금은 `261204_002`의 소스 빌드로 바뀌어 해당하지 않는다.
  - 크레이트·npm 패키지 안에 함께 든 다른 라이선스 코드

## 재개 메모

완료. macOS 빌드는 lxml의 GNU libiconv 때문에 Python 검사에서 멈추며, 대응은 `261204_002`에서 담당자가 정한다. 2026-12-04 담당자가 시스템 라이브러리 소스 빌드를 골라 `261204_002`와 ADR 0016에서 진행 중이며, 최종 사양의 설명처럼 지금은 lxml SDK 버전 검사에서 멈춘다. ensurepip의 pip·certifi는 `261204_004`에서 뺐다. MPL-2.0 허용은 담당자의 확인이 필요하다. 허용 라이선스 고지 모으기는 `261204_003`에서 다룬다.
