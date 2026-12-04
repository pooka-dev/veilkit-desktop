---
id: "261204_002_macos-lxml-libiconv"
date: "2026-12-04"
task: "macOS 설치본의 lxml에서 GNU libiconv(LGPL) 제거"
epic: "misc"
status: progress
related-code: [scripts/stage-sidecar.mjs, scripts/lxml-macos.mjs, scripts/lxml-macos.test.mjs, scripts/license-audit.mjs, scripts/license-audit.test.mjs, third_party/sidecar-python/lxml-build-constraints.txt, third_party/sidecar-python/packages.json, README.md, THIRD_PARTY_NOTICES.md]
spec: "none: 앱 화면과 사이드카 계약 변경 없음, 빌드 절차와 중단 조건은 README와 THIRD_PARTY_NOTICES.md에 기록"
adr: "docs/adr/0016-macos-lxml-system-libraries.md"
review: "passed (2026-12-04, rounds 2)"
links: [agent-work/misc/done/261204_001_dependency-license-gate.md, docs/adr/0015-dependency-license-gate.md, agent-work/misc/pending/261204_003_release-license-notices.md]
---

# macOS 설치본의 lxml에서 GNU libiconv(LGPL) 제거

## 목표

macOS 설치본이 사이드카와 함께 동봉하는 lxml 6.2.0 universal2 휠은 GNU libiconv(LGPL-2.1 이상)를 정적으로 링크한다. 이 휠은 python-docx를 거쳐 docx·hwpx 처리에 쓰인다. 담당자의 GPL·LGPL 배제 결정에 맞게 이 구성요소를 없애고, macOS 빌드가 `261204_001`의 라이선스 검사를 통과하게 한다.

## 범위

2026-12-04 담당자가 "시스템 라이브러리 기준으로 lxml 소스 빌드"를 골랐다.

- macOS 빌드는 lxml 휠을 받지 않는다. `sidecar/uv.lock`에 고정한 lxml sdist를 해시로 확인해 빌드한다.
- macOS SDK의 libxml2·libxslt 헤더로 빌드하고, 실행 때는 `/usr/lib`의 시스템 libxml2·libxslt·libexslt·zlib에 동적으로 링크한다. 이 라이브러리들은 운영체제의 일부라 설치본에 넣지 않는다.
- SDK 헤더가 macOS 13의 시스템 라이브러리보다 새로우면 빌드를 멈춘다. macOS 13의 버전은 측정해 `scripts/lxml-macos.mjs`의 `systemLibraries`에 적는다.
- 빌드 의존성(Cython, setuptools)은 `third_party/sidecar-python/lxml-build-constraints.txt`에 해시로 고정한다. uv는 `uv.lock`에 빌드 의존성을 기록하지 않는다.
- `lxml.isoschematron`은 설치 후 지운다. `RNG2Schtrn.xsl`과 `XSD2Schtrn.xsl`에 라이선스가 없고, 사이드카에서 불러오는 곳이 없다.
- 빌드가 결과를 확인한다. lxml 확장 모듈이 시스템 라이브러리 밖을 링크하거나 libxml2·libxslt·libiconv를 품고 있으면 멈추고, 동봉한 인터프리터로 lxml과 python-docx를 불러온다.
- 감사 목록, ADR, README, `THIRD_PARTY_NOTICES.md`를 새 구성에 맞춘다.
- Windows 설치본에는 lxml이 없다(`media` extra).

## Acceptance

- [ ] 담당자가 대응 방법을 정한다.
- [ ] macOS 설치본의 lxml이 GNU libiconv를 품지 않고 시스템 라이브러리에만 동적으로 링크되며, 빌드가 이를 확인한다.
- [ ] SDK의 libxml2·libxslt 헤더가 macOS 13의 시스템 라이브러리보다 새로우면 빌드가 멈춘다.
- [ ] Apple Silicon Mac에서 `npm run build`가 라이선스 검사를 통과하고, docx·hwpx 처리가 동작한다.
- [ ] 최소 지원 버전(macOS 13)에서 동봉한 lxml이 모든 기호를 풀어 불러와지고(`DYLD_BIND_AT_LAUNCH=1`), docx·hwpx 처리가 동작한다.

## 체크포인트

- [x] CP-01 담당자가 대응 방법을 정한다
  - 근거: 2026-12-04 담당자 응답 "시스템 라이브러리 기준으로 lxml 소스 빌드 (추천): macOS에 기본 내장된 라이브러리를 쓰도록 직접 빌드하면 LGPL 정적 링크 문제를 피하면서 기능도 유지할 수 있습니다."
- [x] CP-02 macOS 빌드 경로를 구현한다(sdist 확인, SDK 헤더 설정, 고정한 빌드 의존성, 휠 설치)
  - 근거: `scripts/lxml-macos.mjs`의 `buildLxml`(uv.lock의 sdist SHA-256 확인과 캐시, 빌드 PC의 `SDKROOT`·`DEVELOPER_DIR`로 고르고 다른 빌드 설정은 지운 환경에서 찾은 SDK, 그 경로로 고정한 `SDKROOT`, 셸에 안전한 임시 폴더의 `xml2-config`·`xslt-config`, SDK 헤더 버전 상한, `uv build --build-constraints … --require-hashes`)과 `stage-sidecar.mjs`의 macOS 경로(`--no-emit-package lxml`로 내보내기, 빌드한 휠을 `--no-deps`로 설치, `pruneLxml`, lxml·python-docx 불러오기). `node --test scripts/lxml-macos.test.mjs` 9개 통과. Windows에서 같은 `uv build --build-constraints … --require-hashes`를 Cython·setuptools 해시를 바꾼 제약 파일로 실행하면 해시 불일치로 멈추는 것과, macOS용 내보내기(`--no-emit-package lxml`)를 `uv pip install --dry-run --python-platform aarch64-apple-darwin`으로 해석할 수 있는 것을 확인했다. 스모크 코드는 lxml 6.1.3과 python-docx가 있는 veilkit-oss 개발 환경에서 실행해 문법과 API를 확인했다. lxml 6.2.0 sdist의 `setupinfo.py`를 읽어 `WITH_XML2_CONFIG`, `--cflags`·`--libs` 처리, 고정 라이브러리 목록, `xcrun --show-sdk-path`로 만드는 `-isysroot`를 확인했다.
- [x] CP-03 링크 검사와 SDK 버전 상한을 구현하고 단위 테스트로 확인한다
  - 근거: `lxmlProblems`(`otool -L`이 `/usr/lib`·`/System/Library` 밖을 가리키는지, `nm -gU`에 `_xml`·`_html`·`_xslt`·`_exslt`·`_iconv`·`_libiconv`·`_inflate`·`_deflate`·`_gz` 심볼이 있는지, 시스템 libxml2 링크가 있는지, `isoschematron`이 남았는지)를 `stage-sidecar.mjs`의 `assertNoGpl`에 연결. `sdkProblems`가 숫자 순서로 버전을 비교하고 기록이 없으면 멈춘다. `node --test scripts/*.test.mjs` 30개 통과. 저장소 밖 세션 스크래치의 변이 스크립트로 `lxml-macos.mjs` 사본에 변이 31개를 넣어 모두 테스트가 잡았다(2차 리뷰 수정 포함). 이 스크립트는 저장소에 두지 않았다.
- [x] CP-04 감사 목록과 문서를 갱신한다
  - 근거: `packages.json` darwin lxml을 `BSD-3-Clause AND PSF-2.0 AND LicenseRef-ElementTree`로 바꾸고 `licenseRefs`에 ElementTree 정의 추가, 실데이터 테스트가 두 플랫폼 모두 문제 없음을 확인. ADR 0016 작성과 인덱스 등록, ADR 0015·README·`THIRD_PARTY_NOTICES.md`에서 "macOS 빌드가 멈춘다"는 서술을 소스 빌드 서술로 교체. 1차·2차 리뷰 뒤 ADR 0016에 SDK 선택(`SDKROOT`, `DEVELOPER_DIR`), SDK 버전 상한, 불러오기 확인과 지연 바인딩의 한계, 임시 폴더, 링크 방식, 보안 수정이 OS 업데이트에 달린다는 비용을 반영하고 README에 버전 기록 전 빌드가 멈춘다는 안내와 SDK 선택, `TMPDIR` 조건을 넣었다. 2026-12-04 최종 코드로 Windows 전체 빌드가 통과했다(`261204_004` CP-04).
- [ ] CP-05 macOS 13에서 시스템 libxml2·libxslt 버전을 측정해 `systemLibraries`에 기록한다
- [ ] CP-06 Apple Silicon Mac에서 `npm run build`와 docx·hwpx 처리를 확인한다
- [ ] CP-07 macOS 13에서 동봉한 lxml을 확인한다

## 예외 케이스

- **1차 리뷰(2026-12-04) major 2건, minor 4건: 모두 수용해 고쳤다.**
  - 빌드가 만든 lxml을 불러오지 않음(major): 스모크 테스트의 `file_capabilities`는 모듈이 있는지만 본다. macOS 확장은 `-undefined dynamic_lookup`으로 링크되어 기호 누락이 불러오거나 처음 호출할 때에야 드러난다. macOS 스모크에 `import docx, lxml.etree, lxml.objectify`, 외부 엔터티와 네트워크를 끈 파서, 빈 XSLT를 더했다.
  - SDK 헤더 버전 상한 없음(major): 새 Xcode의 헤더로 컴파일하면 macOS 13에 없는 함수를 부를 수 있고, lxml의 `-w` 때문에 경고도 없다. `sdkProblems`가 SDK 헤더 버전을 macOS 13 버전(`systemLibraries`)과 비교해 높거나 기록이 없으면 `uv build` 전에 멈춘다. 공개 자료에서 macOS 13의 버전을 확인하지 못해 값을 비워 두었다(CP-05).
  - `SDKROOT`가 헤더와 링크에 다른 SDK를 줌: lxml 빌드 환경의 `SDKROOT`를 `xcrun`이 찾은 SDK 경로로 고정한다. SDK 선택 방법은 2차 리뷰에서 다시 고쳤다.
  - 대체 config 스크립트 경로를 lxml이 셸로 실행: 스크립트를 `tmpdir()` 아래 새 폴더에 두고, 그 상위 경로와 SDK 경로에 공백·따옴표·셸 특수 문자가 있으면 멈춘다. 폴더는 빌드가 실패해도 지운다.
  - ADR에 보안 수정 비용이 빠짐: PyPI 휠의 libxml2 2.14.6·libxslt 1.1.43 보안 백포트 대신 사용자 Mac의 라이브러리가 파싱한다는 점을 Consequences에 적었다.
  - ADR의 링크 설명이 틀림: lxml이 config 스크립트에서 가져가는 것과 직접 링크하는 목록을 `setupinfo.py`에 맞춰 고쳤다.
- **2차 리뷰(2026-12-04) minor 7건: 모두 수용해 고쳤다.** 1차 수정 6건은 코드와 기록에 반영되었다고 확인했다.
  - 코드 주석과 ADR의 체크포인트 번호가 작업 파일과 다름: `systemLibraries` 주석을 CP-05로, ADR 0016 Consequences를 CP-05·CP-06·CP-07로 고쳤다.
  - 빌드 PC의 임시 폴더 경로에 공백이나 `~`가 있으면 단위 테스트가 실패: 셸은 단어 맨 앞의 `~`만 펼치므로 절대 경로 안의 `~`(Windows의 8.3 짧은 이름 등)는 허용했다. 공백이 있는 경로에서는 테스트가 이유를 남기고 건너뛴다. `TMPDIR`에 공백이 있으면 빌드가 멈춘다는 점을 README에 적었다.
  - 오래된 SDK를 고를 방법이 `DEVELOPER_DIR`뿐: 빌드 PC의 `SDKROOT`를 `xcrun --sdk`로 넘겨 SDK를 고르게 했다. 컴파일러·링커 같은 다른 빌드 설정은 계속 지운다. 오류 문구, ADR, README에 두 방법을 적었다.
  - `DEVELOPER_DIR`·`TMPDIR`을 남기는 것을 지키는 테스트가 없음: 두 테스트 입력에 넣고 남는지 확인한다. 변이 검사에 두 변수를 지우는 변이를 더했다.
  - 불러오기만으로는 지연 바인딩된 기호 누락을 놓칠 수 있음: 빌드 PC의 스모크는 쓰는 범위만 확인한다고 ADR에 적었다. CP-07은 `DYLD_BIND_AT_LAUNCH=1`로 불러오고 docx·hwpx 처리를 돌린다(Acceptance, 재개 메모).
  - ADR 0015가 감사 목록 테스트를 Windows만 본다고 씀: Windows·macOS로 고쳤다.
  - CP-03 근거의 변이 스크립트를 재현할 수 없고 심볼 목록에 `_html`이 빠짐: 스크립트가 저장소 밖 스크래치에 있다고 밝히고 `_html`을 넣었다.
- **2차 리뷰 확인 필요 항목**: Mac이 필요하다. 아래 재개 메모의 확인 목록에 넣었다. lxml `LICENSES.txt`의 "Binary wheels" 문단(공식 휠의 LGPL iconv)은 소스 빌드한 lxml에도 실리므로 `261204_003`의 고지 범위에 넣었다.

## 재개 메모

CP-01~CP-04와 1·2차 리뷰를 마쳤다. CP-05~CP-07은 Mac이 필요해 이 Windows PC에서는 확인할 수 없다. CP-05를 마치기 전에는 macOS 빌드가 SDK 버전 검사에서 멈춘다.

CP-05: 지원하는 가장 이른 macOS 13.x에서 측정한다. Apple은 OS 패치 릴리스에서 라이브러리 버전을 올리기도 한다. `sw_vers; xmllint --version 2>&1 | head -1; xsltproc --version`의 결과를 근거에 남기고, 버전을 `scripts/lxml-macos.mjs`의 `systemLibraries`에 적는다. 빌드 PC의 SDK 헤더 버전은 `grep -n DOTTED_VERSION "$(xcrun --show-sdk-path)/usr/include/libxml2/libxml/xmlversion.h" "$(xcrun --show-sdk-path)/usr/include/libxslt/xsltconfig.h"`로 본다. 더 새로우면 `SDKROOT`로 오래된 SDK(예: `macosx14.0`)를, 또는 `DEVELOPER_DIR`로 오래된 Xcode를 고른다.

CP-06: Apple Silicon Mac에서 처음 빌드할 때 함께 확인할 것:

- lxml 빌드 로그에 "Building without Cython"과 SDK 헤더 버전이 나오고, Cython 3.3.2·setuptools 84.2.1이 해시 확인을 거쳐 설치되는가?
- `otool -L`에 `/usr/lib/libxml2.2.dylib`·`libxslt.1.dylib`·`libexslt.0.dylib`·`libz.1.dylib`가 보이는가?
- `nm -m lxml/etree*.so | grep "dynamically looked up"`의 출력이 비어 있는가? 모든 `_xml*`·`_xslt*`·`_exslt*` 기호가 시스템 라이브러리에 묶여야 한다.
- `nm -gU lxml/*.so | grep -E ' _(xml|html|xslt|exslt|iconv|libiconv|inflate|deflate|gz)'`가 비어 있는가? lxml 자체 심볼을 `lxmlProblems`가 잘못 잡지 않는지 본다.
- `ls lxml/includes`에 `libxml`·`libxslt` 폴더가 없고, `lxml-6.2.0.dist-info/licenses`에 `LICENSES.txt`가 있는가?
- 빌드한 lxml의 `METADATA`에 `License-Expression`이 생기지 않았는가? sdist는 `License: BSD-3-Clause`만 적는다. setuptools 84가 이를 `License-Expression: BSD-3-Clause`로 쓰면 감사 목록과 달라 빌드가 멈춘다. 그때는 목록의 라이선스가 아니라 비교 규칙을 검토한다.
- 동봉 Python 폴더에서 `.whl`이 발견되지 않는가? Windows 런타임에는 `Lib/test`가 없어 ensurepip의 휠만 있었다.
- python-docx와 openpyxl이 `lxml.isoschematron`을 불러오지 않는가? `grep -rn isoschematron <site-packages> --include=*.py | grep -v /lxml/`
- `SDKROOT=macosx<버전>`으로 SDK를 고른 빌드와 공백이 든 체크아웃 경로에서도 빌드되는가? `TMPDIR`에 공백이 있으면 멈추는 것이 정상이다.
- Python 검사의 문제가 없는가?
- `BUILD` 관련 문구("The Python build is unknown…" 또는 "differs")가 나오지 않는가? `stage-sidecar.mjs`는 macOS에서 uv 설치 루트(`dirname(dirname(installed))/BUILD`)를 읽는데, 이 경로는 실제 Mac에서 확인하지 못했다.
- `packages.json`의 darwin 런타임 목록(Tcl/Tk 9.0, itcl, thread, Expat 2.6.3)이 실제 런타임과 같은가?

CP-07: macOS 13에서 `DYLD_BIND_AT_LAUNCH=1 python3.12 -I -c "import lxml.etree as e, lxml.objectify, docx; print(e.LIBXML_VERSION, e.LIBXML_COMPILED_VERSION, e.LIBXSLT_VERSION, e.LIBXSLT_COMPILED_VERSION)"`가 기호 누락 없이 되고, 컴파일 버전이 실행 버전보다 높지 않은가? 이어서 설치본으로 docx·hwpx 파일을 한 번씩 처리한다.
