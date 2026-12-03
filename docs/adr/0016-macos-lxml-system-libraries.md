# ADR-0016 macOS의 lxml을 시스템 라이브러리로 소스 빌드

- **Status** Accepted
- **Date** 2026-12-04
- **Refs** `261204_002_macos-lxml-libiconv`
- **Supersedes** 없음

## Context

[ADR 0015](0015-dependency-license-gate.md)의 라이선스 검사는 macOS 빌드를 멈춘다. PyPI의 lxml 6.2.0 macOS 휠이 다음 라이브러리의 복사본을 정적으로 링크하기 때문이다.

- libxml2, libxslt, libexslt, zlib
- GNU libiconv(LGPL-2.1)

python-docx가 lxml을 쓰므로, 휠을 빼면 docx·hwpx 처리가 사라진다. 2026-12-04에 담당자가 대응 방법으로 "시스템 라이브러리 기준으로 lxml 소스 빌드"를 골랐다.

macOS는 `/usr/lib`에 libxml2, libxslt, libexslt, zlib, libiconv를 운영체제의 일부로 둔다. 헤더는 Xcode Command Line Tools의 SDK에 있다. lxml sdist에는 Cython이 미리 만든 C 소스가 들어 있어, 빌드 PC에는 C 컴파일러만 있으면 된다.

lxml 자체의 라이선스는 `LICENSES.txt`가 적는다.

- 기본은 BSD-3-Clause다.
- ElementTree에서 온 코드는 ElementTree 라이선스, CPython에서 온 코드는 PSF-2.0이다.
- `test.py`는 GPL이지만 sdist의 테스트 실행기일 뿐, 휠에 들어가지 않는다.
- `lxml.isoschematron`의 `RNG2Schtrn.xsl`과 `XSD2Schtrn.xsl`에는 라이선스가 없다.

## Decision

- macOS 빌드는 PyPI의 lxml 휠을 쓰지 않는다. `sidecar/uv.lock`에서 lxml을 빼고 내보낸 뒤 lxml만 따로 빌드한다. 구현은 `scripts/lxml-macos.mjs`가 맡는다.
- 소스와 빌드 도구를 고정한다.
  - 소스: `sidecar/uv.lock`에 적힌 lxml sdist. 받은 파일의 SHA-256이 lock과 같아야 한다. 같으면 `src-tauri/target/lxml-macos`에 보관해 다음 빌드에 쓴다.
  - 빌드 도구: [`third_party/sidecar-python/lxml-build-constraints.txt`](../../third_party/sidecar-python/lxml-build-constraints.txt)에 Cython과 setuptools의 버전과 해시를 고정한다. uv가 `--require-hashes`로 확인한다. `uv.lock`은 빌드 의존성을 기록하지 않기 때문이다.
- 시스템 라이브러리에 링크한다.
  - `xcrun --show-sdk-path`로 찾은 SDK의 헤더를 가리키는 `xml2-config`·`xslt-config` 대체 스크립트를 만든다. lxml은 `--cflags`의 `-I`를 헤더 경로로, 나머지를 컴파일 옵션으로, `--libs`의 `-L`을 라이브러리 경로로 가져간다. 링크할 라이브러리는 자기 목록(`-lxslt -lexslt -lxml2 -lz -lm`)을 쓴다. 대체 스크립트는 `-I`와 `-l`만 출력하므로, 이 목록은 `-isysroot`로 준 SDK의 스텁에 링크되고 실행 때는 `/usr/lib`의 라이브러리를 쓴다.
  - 버전은 SDK 헤더의 `LIBXML_DOTTED_VERSION`과 `LIBXSLT_DOTTED_VERSION`에서 읽는다.
  - SDK는 `xcrun --show-sdk-path`로 찾는다. 빌드 PC의 `SDKROOT`(SDK 이름이나 경로)는 `xcrun --sdk`로 넘기고, `DEVELOPER_DIR`은 그대로 둔다. 컴파일러·링커 같은 다른 빌드 설정은 지운다.
  - lxml 빌드 환경의 `SDKROOT`를 찾은 SDK 경로로 고정한다. 그래야 컴파일러와 lxml의 `-isysroot`가 같은 SDK를 쓴다.
  - lxml은 대체 스크립트를 셸로 실행한다. 그래서 스크립트는 따옴표가 필요 없는 임시 폴더에 두고 빌드 후 지운다. SDK 경로나 임시 폴더(`TMPDIR`) 경로에 공백이나 셸 특수 문자가 있으면 멈춘다.
  - 대상은 arm64, `MACOSX_DEPLOYMENT_TARGET=13.0`이다. 13.0은 앱이 지원하는 최소 버전이다.
  - SDK 헤더의 libxml2·libxslt 버전이 macOS 13의 `/usr/lib` 버전보다 높으면 빌드를 멈춘다. 새 헤더로 컴파일한 lxml은 macOS 13에 없는 함수를 부를 수 있고, lxml은 `-w`로 경고를 모두 끄므로 빌드 중에는 드러나지 않는다. macOS 13의 두 버전은 `scripts/lxml-macos.mjs`의 `systemLibraries`에 적는다. 아직 측정하지 않아 비어 있고, 비어 있으면 빌드가 멈춘다. 기본 SDK가 더 새로우면 `SDKROOT`로 오래된 SDK(예: `macosx14.0`)를 고르거나 `DEVELOPER_DIR`로 오래된 Xcode를 골라 빌드한다.
  - 빌드 PC의 컴파일러·링커·pkg-config 설정과 lxml 빌드 설정(`STATIC_DEPS` 등)은 지운다. Homebrew 라이브러리나 lxml의 정적 빌드가 끼어들지 못하게 하려는 것이다.
- `lxml.isoschematron`은 설치 후 지운다. 라이선스가 없는 XSL 파일을 담고 있고, 사이드카에서 불러오는 곳이 없다.
- 동봉 직전에 결과를 확인한다. 다음 경우 빌드가 멈춘다.
  - lxml 확장 모듈이 `/usr/lib`이나 `/System/Library` 밖의 라이브러리를 링크한다(`otool -L`).
  - 확장 모듈이 libxml2·libxslt·libexslt·zlib·iconv의 심볼을 직접 정의한다(`nm -gU`). 라이브러리 복사본을 품었다는 뜻이다.
  - 어느 모듈도 `/usr/lib/libxml2.2.dylib`를 링크하지 않는다.
  - `lxml/isoschematron`이 남아 있다.
  - 동봉한 인터프리터가 `lxml.etree`, `lxml.objectify`, python-docx를 불러오지 못하거나, 외부 엔터티를 끈 파서와 빈 XSLT를 만들지 못한다. 링크 검사만으로는 빌드 PC에서 기호가 풀리는지 알 수 없기 때문이다. 지연 바인딩된 함수는 처음 호출할 때 풀리므로, 이 확인은 빌드 PC에서 쓰는 범위만 본다. 최소 지원 버전에서는 `DYLD_BIND_AT_LAUNCH=1`로 모든 기호를 불러올 때 풀어 확인한다(`261204_002` CP-07).
- [`packages.json`](../../third_party/sidecar-python/packages.json)은 darwin의 lxml을 `BSD-3-Clause AND PSF-2.0 AND LicenseRef-ElementTree`로 적는다. 함께 든 네이티브 라이브러리는 적지 않는다. 시스템 라이브러리는 설치본에 들어가지 않는다.

## Alternatives

| 검토한 선택 | 판단 근거 |
| --- | --- |
| PyPI 휠을 그대로 쓰고 LGPL 의무를 이행 | 2026-12-03에 정한 GPL·LGPL 배제 결정과 맞지 않는다. 재링크할 수 있는 형태도 제공해야 한다. |
| docx·hwpx를 macOS에서 빼기 | 라이선스 문제는 사라지지만, macOS 사용자가 쓸 수 있는 형식이 줄어든다. |
| lxml의 정적 빌드(`STATIC_DEPS`)에서 libiconv만 빼기 | libxml2·libxslt 소스를 받아 빌드하는 경로가 늘고, 그 버전과 라이선스를 따로 관리해야 한다. 시스템 라이브러리로 충분하다. |
| Homebrew의 libxml2에 링크 | 사용자 Mac에 Homebrew가 있다고 가정할 수 없고, 동봉하면 라이브러리 관리가 늘어난다. |
| 빌드 의존성을 `sidecar/uv.lock`에 고정 | uv는 lock에 빌드 의존성을 기록하지 않는다. 별도 제약 파일을 `--build-constraints`와 `--require-hashes`로 쓰는 것이 uv가 지원하는 방법이다. |

## Consequences

- macOS 설치본의 lxml에는 GNU libiconv가 없다. lxml이 쓰는 XML 라이브러리는 운영체제의 것이라 설치본의 고지 대상이 아니다.
- docx·hwpx·xlsx를 읽는 XML 파서의 보안 수정이 Apple의 OS 업데이트에 달린다. PyPI 휠은 lxml 릴리스마다 libxml2·libxslt 보안 수정을 함께 내지만(lxml 6.2.0은 libxml2 2.14.6, libxslt 1.1.43), 이제 사용자 Mac의 라이브러리가 파싱한다. 오래된 macOS를 업데이트하지 않은 사용자는 그 버전의 알려진 결함을 그대로 갖는다. 파서는 외부 엔터티와 네트워크 접근을 끈 설정으로 쓴다.
- macOS 빌드 PC에는 Xcode Command Line Tools(`xcrun`, clang)가 필요하다. 첫 빌드는 lxml sdist와 Cython·setuptools를 받으므로 네트워크가 필요하다.
- 동작은 macOS 버전마다 다른 시스템 libxml2 위에서 확인해야 한다.
  - SDK 헤더는 빌드 PC의 Xcode 버전을 따르고, 실행 때의 라이브러리는 사용자 Mac의 버전을 따른다.
  - macOS 13의 libxml2·libxslt 버전을 측정해 `systemLibraries`에 적기 전에는 macOS 빌드가 멈춘다(`261204_002`). 최소 지원 버전에서 lxml이 불러와지는지도 그때 확인한다.
- lxml을 올릴 때는 `sidecar/uv.lock`, `packages.json`의 감사와 함께 `LICENSES.txt`를 다시 읽는다. 빌드 도구를 올릴 때는 제약 파일의 해시를 갱신한다.
- `lxml.isoschematron`을 쓰는 코드는 macOS 설치본에서 동작하지 않는다.
- 이 Windows PC에서는 빌드 흐름과 검사를 단위 테스트로만 확인했다. macOS 13의 버전 측정은 `261204_002` CP-05, Apple Silicon Mac에서의 빌드와 docx·hwpx 처리는 CP-06, macOS 13에서의 확인은 CP-07에서 한다.
