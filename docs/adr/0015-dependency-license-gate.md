# ADR-0015 설치본에 들어가는 의존성의 GPL·LGPL 검사

- **Status** Accepted
- **Date** 2026-12-04
- **Refs** `261204_001_dependency-license-gate`
- **Supersedes** 없음

## Context

2026-12-03에 담당자는 설치본에서 GPL·LGPL 구성요소를 모두 빼기로 정했다. [ADR 0014](0014-source-built-tesseract.md)는 그 결정을 Windows의 Tesseract에 적용했다. 설치본에는 다른 의존성도 들어간다.

- npm 패키지: 화면 번들에 들어가는 실행 의존성. Tailwind와 Vite 같은 빌드 도구도 생성 코드를 웹 자산에 넣는다.
- Rust 크레이트: 앱과 Windows OCR 워커에 링크된다.
- Python: 동봉한 CPython 런타임과 사이드카 패키지. 휠에 함께 들어 있는 네이티브 라이브러리와 vendored 코드도 포함한다.

이전에는 이 의존성들을 따로 확인하지 않았다. `THIRD_PARTY_NOTICES.md`는 "각자의 라이선스로 설치된다"고만 적었다. 2026-12-04에 확인한 결과는 다음과 같다.

- npm 패키지 170개(실행 12개, devOptional 2개, 개발 156개)와 Rust 크레이트(Windows 앱 274개, Windows OCR 워커 23개, macOS 앱 269개)는 모두 GPL 계열을 선택지로도 두지 않는다.
- Windows Python 묶음은 GPL·LGPL 없이 쓸 수 있다. GPL을 선택지로 둔 경우는 GPL이 아닌 쪽을 고른다.
  - FreeType(Pillow와 PDFium): `FTL OR GPL-2.0-or-later`
  - cryptography의 크레이트 self_cell: `Apache-2.0 OR GPL-2.0-only`
- macOS의 lxml 6.2.0 universal2 휠은 GNU libiconv(LGPL-2.1 이상)를 정적으로 링크한다.
  - 근거: 휠의 `licenses/LICENSES.txt`, `etree.so` 안의 `libiconv_open`
  - python-docx가 lxml을 쓴다.
  - 대응은 [ADR 0016](0016-macos-lxml-system-libraries.md)에서 정했다. macOS는 lxml을 시스템 라이브러리에 링크해 소스에서 빌드한다.
- MPL-2.0은 GPL·LGPL이 아니지만 파일 단위 카피레프트다. 다음 의존성이 MPL-2.0이다.
  - 앱에 링크되는 크레이트 option-ext(Tauri → dirs)
  - Tauri 매크로가 빌드 때만 쓰는 cssparser, cssparser-macros, selectors, dtoa-short
  - CPython의 ensurepip에 든 pip가 vendored한 certifi. 2026-12-04 담당자 요청으로 런타임을 복사할 때 `ensurepip`을 빼서 설치본에 들어가지 않는다(`261204_004`).
  - 개발 도구 lightningcss

Python 패키지의 `METADATA`는 휠에 들어 있는 네이티브 라이브러리를 적지 않는다. lxml도 `BSD-3-Clause`만 적는다. 그래서 등록 정보만 읽는 검사로는 libiconv를 찾지 못한다.

## Decision

- `scripts/stage-sidecar.mjs`가 `scripts/license-audit.mjs`로 의존성을 검사한다. 검사를 통과하지 못하면 빌드가 멈춘다.
  - 빌드 전에 npm과 Cargo 의존성을 검사한다.
  - Python 패키지를 설치한 뒤, 동봉 직전에 Python 런타임과 패키지를 검사한다.
  - 검사를 통과하면 빌드 로그에 그 사실을 한 줄씩 남긴다.
- 라이선스는 SPDX 식으로 읽는다(`AND`, `OR`, `WITH`, 괄호, Cargo의 옛 `/`). 식별자는 `license-audit.mjs`의 `allowedLicenses` 목록과 대조한다.
  - 목록에 있는 라이선스만으로 이루어진 선택지가 있어야 통과한다. 둘 중 고를 수 있으면 목록에 있는 쪽으로 배포한다.
  - GPL·LGPL·AGPL 계열은 목록에 넣지 않는다.
  - 목록에 없는 식별자(`UNLICENSED`, 철자를 바꾼 GPL 등), 읽을 수 없는 식, 빈 라이선스는 빌드를 멈춘다. `WITH` 뒤에는 `allowedExceptions`의 예외만 받는다.
  - `LicenseRef-` 식별자는 그것을 정의한 문서 안에서만 뜻이 있다. 그래서 허용 목록에 넣지 않는다. 감사 파일(`packages.json`, `components.json`)이 `licenseRefs`에 정의한 것만 그 파일 안에서 통과한다. npm과 Cargo의 `LicenseRef-`는 항상 멈춘다. `licenseRefs`에 `LicenseRef-`가 아닌 식별자를 적어도 효력이 없다. 정의한 id는 GPL 계열 검사를 거치지 않으므로, 정의를 더할 때도 그 원문을 읽고 판단한다.
    - `LicenseRef-Public-Domain`: pyahocorasick가 `METADATA`에 적은 Public-Domain 부분
    - `LicenseRef-Leptonica-encoding`: Leptonica `encoding.c`의 zlib 형식 허가 문구
  - 목록에 식별자를 더하려면 그 라이선스 원문을 읽고 판단해야 한다. MPL-2.0은 위 의존성 때문에 목록에 있다.
  - Tesseract 구성요소도 `stage-tesseract.mjs`에서 같은 목록으로 확인한다.
- npm: `package-lock.json`의 모든 패키지를 본다. 개발 의존성도 포함한다. 빌드 도구가 웹 자산에 코드를 넣기 때문이다. 이 저장소의 루트와 워크스페이스, 링크 항목만 건너뛴다. 링크가 가리키는 대상은 자기 경로에서 검사한다.
- Cargo: 대상 플랫폼으로 거른 `cargo metadata --locked`에서 일반 의존성과 빌드 의존성을 따라간다.
  - 개발 의존성과 워크스페이스 멤버는 제외한다. 경로 크레이트라도 멤버가 아니면 검사한다.
  - 대상은 `src-tauri`이고, Windows에서는 `native/windows-ocr`도 포함한다.
- Python: [`third_party/sidecar-python/packages.json`](../../third_party/sidecar-python/packages.json)에 플랫폼별 감사 결과를 둔다.
  - 담는 것: 런타임 버전과 빌드, 런타임에 들어 있는 라이브러리, 패키지 이름·버전·라이선스, 휠이 함께 담은 네이티브 라이브러리와 그 라이선스
  - 설치된 배포판이 목록과 다르면 빌드가 멈춘다. 이름이나 버전이 다를 때, 목록에 있는데 설치되지 않았을 때, `License-Expression`이 목록의 라이선스와 다를 때가 해당한다.
  - 런타임은 동봉한 인터프리터가 보고하는 버전과 uv 설치 루트의 `BUILD`를 목록과 비교한다. `BUILD`가 없으면 빌드를 확인할 수 없으므로 멈춘다.
  - 휠 내용은 사람이 감사해 목록에 적는다. 근거는 라이선스 폴더, SBOM, 링크된 라이브러리, 바이너리 안의 라이브러리 문자열이다.
  - 런타임은 `site-packages`와 `ensurepip` 없이 복사한다. 동봉할 Python 폴더에 휠 파일이 남아 있으면 빌드가 멈춘다. 감사는 설치된 배포판을 다루고, 나중에 설치하려고 넣어 둔 휠의 내용은 다루지 않기 때문이다.
- macOS의 lxml 문제는 이 결정에서 해결하지 않았다. 후속 작업 `261204_002_macos-lxml-libiconv`에서 담당자가 소스 빌드를 골랐다([ADR 0016](0016-macos-lxml-system-libraries.md)).

## Alternatives

| 검토한 선택 | 판단 근거 |
| --- | --- |
| cargo-deny, license-checker, pip-licenses 같은 도구 사용 | 빌드 PC에 도구가 늘어난다. 또 세 도구 모두 등록 정보만 읽어, lxml처럼 휠에 함께 든 네이티브 라이브러리를 놓친다. 이 저장소에 필요한 규칙은 lockfile과 `cargo metadata`만으로 확인할 수 있다. |
| GPL 계열 식별자만 거부 | `UNLICENSED`, `LicenseRef-GPL-3.0`, `GNU-GPL-3.0`처럼 목록 밖의 철자가 그대로 통과한다. npm은 SPDX 식별자를 검증하지 않는다. |
| SPDX 전체 목록과 대조 | 철자는 걸러지지만, SPDX 목록에는 GPL·LGPL 말고도 의무가 다른 라이선스가 많다. 실제로 쓰는 라이선스만 읽고 허용하는 편이 판단 근거를 남기기 쉽다. |
| npm 실행 의존성만 검사 | Tailwind의 생성 규칙과 Vite의 런타임 도우미가 개발 의존성에서 나와 웹 자산에 들어간다. 개발 의존성 156개도 모두 목록 안의 라이선스라 검사 비용이 거의 없다. |
| 릴리스 때 사람이 확인 | 의존성을 올릴 때마다 다시 확인해야 하는데, 빠뜨려도 드러나지 않는다. 검사가 빌드에 있으면 차이가 생긴 빌드가 멈춘다. |
| Python은 `METADATA`만 검사 | lxml의 GNU libiconv를 찾지 못한다. 휠 내용은 감사 목록에 적고, 빌드는 설치 결과가 목록과 같은지만 확인한다. |
| macOS lxml을 바로 교체 | 대안마다 macOS에서 빌드와 동작을 확인해야 한다. 시스템 libxml2·iconv로 소스 빌드, docx·hwpx 제외, LGPL 의무 수용이 있다. 이 Windows PC에서는 확인할 수 없어 담당자 결정으로 넘겼다. 결정은 [ADR 0016](0016-macos-lxml-system-libraries.md)에 있다. |

## Consequences

- 설치본에 들어가는 npm·Cargo·Python 의존성에 GPL·LGPL이나 목록에 없는 라이선스가 새로 들어오면 빌드가 멈춘다. 라이선스를 적지 않은 패키지도 멈춘다.
- `sidecar/uv.lock`을 바꾸면 `packages.json`을 다시 감사해야 한다. 단위 테스트는 목록 버전이 lock과 같은지, Windows·macOS 목록이 모두 허용 목록 안인지 확인한다.
- macOS 설치본은 lxml을 소스에서 빌드해야 검사를 통과한다([ADR 0016](0016-macos-lxml-system-libraries.md)). Mac에서의 확인은 `261204_002`에 남아 있다.
- 크레이트나 npm 패키지 안에 다른 라이선스의 코드가 함께 들어 있는 경우는 선언한 라이선스만 본다. Python만 휠 내용까지 감사한다.
- MPL-2.0 파일을 실행 파일로 배포하면, 받는 사람에게 그 소스를 얻는 방법을 알려야 한다. 설치본에 들어가는 MPL-2.0 코드는 option-ext뿐이고, 수정 없이 쓰므로 crates.io의 원본이 그 소스다.
- 이 검사는 라이선스 종류를 막을 뿐, 허용 라이선스의 고지를 설치본에 모으지는 않는다.
  - 들어 있는 것: CPython의 `LICENSE.txt`, 외부 Python 패키지가 `*.dist-info`에 담은 라이선스 파일
  - 아직 없는 것: npm 패키지, Rust 크레이트, CPython에 포함된 OpenSSL·SQLite 같은 라이브러리의 고지, MPL-2.0 소스 안내
  - 외부 배포 전에 후속 작업 `261204_003_release-license-notices`에서 정리한다.
