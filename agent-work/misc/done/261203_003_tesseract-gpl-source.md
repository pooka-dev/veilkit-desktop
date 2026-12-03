---
id: "261203_003_tesseract-gpl-source"
date: "2026-12-03"
task: "Windows 설치본의 Tesseract에서 GPL·LGPL 구성요소 제거"
epic: "misc"
status: done
completed-at: "2026-12-04"
related-code: [scripts/stage-tesseract.mjs, scripts/stage-tesseract.test.mjs, scripts/license-audit.mjs, scripts/stage-sidecar.mjs, scripts/build-windows.ps1, third_party/tesseract-windows/vcpkg.json, third_party/tesseract-windows/triplets/x64-windows-static-release.cmake, third_party/tesseract-windows/components.json, third_party/tesseract-windows/licenses/, THIRD_PARTY_NOTICES.md, README.md]
spec: "none: 앱 화면과 사이드카 계약 변경 없음, 설치본 구성은 README와 THIRD_PARTY_NOTICES.md에 기록"
adr: "docs/adr/0014-source-built-tesseract.md"
review: "passed (2026-12-04, rounds 3)"
links: [agent-work/misc/done/261203_002_tesseract-third-party-notices.md, docs/adr/0013-audited-tesseract-bundle.md, agent-work/misc/done/261204_001_dependency-license-gate.md, agent-work/misc/pending/261204_003_release-license-notices.md]
---

# Windows 설치본의 Tesseract에서 GPL·LGPL 구성요소 제거

## 목표

Windows 설치본을 외부에 배포하기 전에, 동봉한 Tesseract에서 GPL·LGPL 구성요소를 모두 없앤다. 그러면 소스를 따로 제공할 의무가 생기지 않는다.

## 범위

`261203_002`의 동봉본(UB Mannheim 5.4.0, DLL 26개)에는 GPL 계열 구성요소 셋이 있었다.

- JBIG-KIT 2.1(GPL-2.0 이상). LibTIFF가 불러온다.
- GNU libiconv 1.17(LGPL-2.1 이상). libarchive가 불러온다.
- GCC 런타임(GPL-3.0 이상, 런타임 예외 적용)

JBIG-KIT가 같은 프로세스에 들어가 소스 제공 범위가 동봉 구성요소 전체로 넓어질 수 있어, 원래 이 작업은 제공 방식을 정하는 것이었다. 2026-12-03에 담당자가 GPL·LGPL을 쓰지 않는 구성으로 모두 바꾸기로 정했다. 범위는 다음과 같다.

- Tesseract를 직접 빌드한다.
- 빌드가 GPL·LGPL 구성요소를 막는다.
- 고지와 문서를 새 구성에 맞춘다.

앱 화면과 사이드카 계약은 바꾸지 않는다.

## Acceptance

- [x] 설치본의 `sidecar\tesseract`에 GPL·LGPL 구성요소(런타임 예외가 있는 GCC 런타임 포함)가 없고, 동봉한 구성요소의 고지가 모두 들어 있다.
- [x] 빌드는 GPL·LGPL 라이선스 구성요소나 감사하지 않은 구성요소가 들어오면 멈춘다.
- [x] 동봉한 Tesseract로 한영 OCR이 이전 동봉본과 같게 동작한다.
- [x] ADR, `THIRD_PARTY_NOTICES.md`, README가 새 구성을 안내한다.

## 체크포인트

- [x] CP-01 담당자가 소스 제공 범위와 방식을 정한다
  - 근거: 2026-12-03 담당자 요청 "GPL·LGPL를 안쓰는 라이센스로 모두 갈아 끼워줄래?" 소스 제공 대신 GPL·LGPL 구성요소를 모두 대체한다. [ADR 0014](../../../docs/adr/0014-source-built-tesseract.md)에 기록했고, [ADR 0013](../../../docs/adr/0013-audited-tesseract-bundle.md)은 `Superseded`로 바꿨다.
- [x] CP-02 GPL·LGPL 없는 Tesseract 구성을 정한다
  - 근거: vcpkg 커밋 `aa51188912cc6622d21fef9663697914f94e2855`(master, 2026-12-03)의 포트를 읽었다. tesseract 5.5.4에서는 curl과 libarchive가 기본 기능이라 끌 수 있다. 2026.10.16 태그의 포트는 둘을 필수로 요구해 쓰지 않았다. leptonica 1.87.0#1은 GIF·OpenJPEG·WebP를 끌 수 있고, tiff 4.7.2는 `-Djbig=OFF`로 빌드한다. 기본 기능을 끄면 tesseract, leptonica, libjpeg-turbo 3.2.1#1, libpng 1.6.59#1, tiff, zlib 1.4가 남는다. 라이선스는 Apache-2.0, BSD-2-Clause, IJG·BSD-3-Clause·Zlib, libpng-2.0, libtiff, Zlib이다. 각 포트는 `vcpkg_install_copyright`로 소스의 라이선스 파일 하나만 설치하고, 포트 패치는 라이선스 파일을 건드리지 않는다. 그래서 그 파일을 버전 태그에서 받아 `licenses/<port>/copyright`에 두었다. Tesseract 5.5.4와 Leptonica 1.87.0에는 NOTICE 파일이 없다(404). 사이드카는 정규화한 PNG만 Tesseract에 넘긴다(`sidecar/src/veilkit_sidecar/media.py`의 `recognize`). 빌드 PC의 MSVC 도구는 Visual Studio 2022 Build Tools 17.14다.
- [x] CP-03 소스 빌드, 감사, 스테이징을 구현한다
  - 근거: 2026-12-04 담당자가 이 빌드 명령만 허용하는 로컬 권한 규칙(`c:\dev\pooka\.claude\settings.local.json`)을 두어 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows.ps1`로 vcpkg를 실행했다. 첫 빌드는 `stageTesseract`에서 감사하지 않은 포트 giflib 6.1.3, openjpeg 2.5.4, libwebp 1.6.0#3 때문에 멈췄다. tesseract 포트가 leptonica를 기본 기능째 요구해 GIF·OpenJPEG·WebP가 켜지기 때문이다. 세 포트의 라이선스(MIT, BSD-2-Clause, BSD-3-Clause)를 업스트림 원문과 대조해 `components.json`과 `licenses/`에 추가했다. 컴파일되는 소스 파일의 저작권 고지 중 라이선스 파일에 없는 것은 `licenses/<port>/source-notices.txt`로 옮겼다(LibTIFF, Leptonica, OpenJPEG, GIFLIB). LibTIFF 라이선스는 `libtiff AND MIT AND BSD-4.3TAHOE`로 고치고 UC Berkeley 출처 문구를 넣었다. 다시 빌드하자 설치된 포트 9개와 버전, `share/<port>/copyright` 원문이 목록과 같았다. 1차 독립 리뷰 뒤 다음을 더했다. `tesseract.exe`의 import·지연 import를 Windows 기본 DLL 목록과 대조한다. vcpkg는 `VCPKG_*` 환경 변수 없이 `--binarysource=clear;default,readwrite`로 실행한다. `installed/vcpkg/updates`도 읽는다. 구성요소 라이선스는 ADR 0015의 허용 목록으로 확인한다. `tesseract.exe`는 KERNEL32.dll과 WS2_32.dll만 불러온다. `node --test "scripts/*.test.mjs"`는 stage-tesseract 테스트 13개를 포함해 20개를 통과했다. 2차 리뷰 뒤에는 Leptonica 식의 `LicenseRef-Leptonica-encoding`을 허용 목록에서 빼고 `components.json`의 `licenseRefs`에 정의했다. 그 정의가 없으면 테스트가 실패한다. `stage-sidecar.mjs`는 스테이징 폴더를 `.sidecar-bundle`로 옮길 때 EPERM·EBUSY·EACCES면 점점 길게 기다리며 최대 10번(약 22초) 다시 시도한다. 파일 하나를 2.5초 잠근 상태에서 실행하자 약 3.0초 뒤 옮겨졌다.
- [x] CP-04 전체 빌드로 설치본 구성과 OCR을 확인한다
  - 근거: 2026-12-04 2차 리뷰 수정 후 `scripts/build-windows.ps1` 종료 코드 0, Veilkit_0.1.0_x64-setup.exe 29.28 MiB, SHA256 F0DD3BAD7F848E53D5C715B2DCDE2ED72D567230446CF772CB7FD5BD4E576717. vcpkg는 "All requested packages are currently installed"로 다시 빌드하지 않았고, `tesseract.exe`는 1차 수정 전 빌드와 SHA-256이 같다(10c817928dbc6758…). `installer.nsi`의 `sidecar\tesseract` 항목은 19개다(2차 수정 후 빌드에서도 19개, DLL 0개). `tesseract.exe`(5,305,856바이트), 한영 데이터 2개, 라이선스 파일 15개, `THIRD_PARTY_NOTICES.txt`가 들어 있고 DLL은 없다. 스테이징한 라이선스 15개는 저장소 원문과 바이트 단위로 같다(2차 수정 후 빌드에서 `diff -rq`로 다시 확인). 스테이징한 `THIRD_PARTY_NOTICES.txt`의 Leptonica 항목은 `BSD-2-Clause AND LicenseRef-Leptonica-encoding AND CC0-1.0`이다. 시스템 폴더만 둔 `PATH`에서 PNG·JPEG·TIFF·WebP 합성 이미지가 모두 "Synthetic OCR check 2026"으로 읽혔다. 한글 합성 이미지 6개(맑은 고딕·굴림·바탕, 32·64px)를 이전 동봉본인 UB Mannheim 5.4.0과 같은 언어 데이터로 비교했다. 텍스트 출력은 바탕 32px의 한 줄만 달랐다. 사이드카가 쓰는 TSV 출력은 3개 이미지에서 단어가 모두 같았고, 상자 하나만 5px 달랐다. 두 버전 모두 굴림체 한글은 거의 읽지 못한다. 동봉한 Python으로 사이드카 `media.recognize`를 실행했다. 맑은 고딕 64px 이미지는 "가상 고객 홍길동 확인 | 서울시 테 스 트 구 예 시 로 12 | Synthetic OCR check 2026"으로 읽혔다. 이 결과는 Tesseract TSV 결과와 같아, Windows OCR 워커가 실패한 뒤 Tesseract로 넘어간 경로다.

## 최종 사양

- Windows 빌드(`scripts/build-windows.ps1` → `scripts/stage-sidecar.mjs`)는 `tesseract.exe`를 vcpkg 커밋 `aa51188912cc6622d21fef9663697914f94e2855`의 포트로 소스에서 빌드한다.
  - triplet은 `x64-windows-static-release`다. 라이브러리와 Microsoft Visual C++ 런타임을 정적으로 링크한다.
  - vcpkg는 `VCPKG_*`·`X_VCPKG_*` 환경 변수 없이 실행한다(`VCPKG_DISABLE_METRICS`만 넘긴다. 2026-12-04 `261204_004`부터는 이 값도 지우고 항상 `1`로 실행한다). 바이너리 소스는 `--binarysource=clear;default,readwrite`로 고정한다.
  - 포트의 기본 기능을 끈다. curl과 libarchive는 들어가지 않는다. JBIG는 tiff 포트가 `-Djbig=OFF`로 고정해 둔다.
- 설치본의 `sidecar\tesseract`에는 `tesseract.exe`, `tessdata\kor.traineddata`·`eng.traineddata`, `licenses\`(원문 15개), `THIRD_PARTY_NOTICES.txt`만 들어간다. DLL은 없다.
- 빌드는 다음 경우에 멈춘다.
  - vcpkg가 설치한 포트나 버전이 `third_party/tesseract-windows/components.json`과 다르다. `installed/vcpkg/updates`도 읽는다.
  - vcpkg가 설치한 `share/<port>/copyright`가 저장소의 원문과 다르다.
  - 구성요소 라이선스가 ADR 0015의 허용 목록과 `components.json`의 `licenseRefs` 밖이다.
  - 고지 파일이 없다.
  - `tesseract.exe` 옆에 DLL이 있거나, import·지연 import가 Windows 기본 DLL 목록(`windowsLibraries`) 밖이다.
  - 언어 데이터의 SHA-256이 목록과 다르다.
  - 시스템 폴더만 둔 `PATH`에서 `--list-langs`에 kor·eng가 없다.
- 스테이징 폴더를 `.sidecar-bundle`로 옮길 때 EPERM·EBUSY·EACCES가 나면 점점 길게 기다리며 최대 10번(약 22초) 다시 시도한다.
- 앱 화면과 사이드카 계약은 바뀌지 않는다. 사이드카는 동봉한 `tesseract.exe`를 별도 프로세스로 실행한다.

## 예외 케이스

- **1차 리뷰 minor 6건: 4건은 수용해 고쳤고, 2건은 `261204_003`으로 이월했다.**
  - 시스템 폴더 `PATH` 검사로는 "Windows 밖의 DLL이 필요 없다"를 증명할 수 없음: 수용. 빌드 PC의 System32에 VC++ 런타임이 있으면 통과하기 때문이다. `peImports`가 import와 지연 import 표를 읽어 `windowsLibraries`와 대조한다. 테스트가 VCRUNTIME140 직접 import와 vcomp140 지연 import를 거부하는지 확인한다.
  - vcpkg가 사용자 환경 변수를 물려받음: 수용. `vcpkgEnvironment`로 `VCPKG_*`·`X_VCPKG_*`를 지우고 `--binarysource`를 고정했다. 테스트가 소문자 이름까지 지워지는지 확인한다.
  - 이전 0.1.0 시험판 위 같은 버전 재설치 때 GPL·LGPL DLL과 옛 라이선스 폴더가 남음: 이월. 설치 전 훅, 버전 올리기, 먼저 제거 안내 중 하나를 담당자가 정해야 한다. 외부 배포 전에 해결한다(`261204_003`).
  - LibTIFF LZW(BSD-4.3TAHOE)의 광고 조항 이행 방법: 이월. UC의 1999년 철회가 적용되는지 법적 판단이 필요하다. ADR 0014 Consequences와 `261204_003`에 적었다.
  - Leptonica의 `encoding.c`(zlib 형식 허가)와 `rbtree.c/.h`(CC0-1.0)가 빠짐: 수용. 라이선스 식을 `BSD-2-Clause AND LicenseRef-Leptonica-encoding AND CC0-1.0`로 고치고 `source-notices.txt`에 두 고지를 넣었다.
  - README의 "JBIG 같은 기본 기능을 꺼서"와 DLL 증명 서술: 수용. JBIG는 포트 고정값으로, 멈춤 조건은 import 기준으로 고쳤다.
- **1차 리뷰 확인 필요 항목**
  - `installed/vcpkg/updates`를 읽지 않음: 수용. 이름 순으로 읽어 status 뒤에 적용한다. 같은 포트가 두 updates 파일에 나오는 테스트로 순서를 확인한다.
  - vcpkg 메트릭 기본 전송: 담당자 결정으로 남긴다. README에 끄는 방법을 적었고 `VCPKG_DISABLE_METRICS`는 그대로 넘긴다. 이후 담당자 요청으로 `261204_004`에서 항상 끄게 바꿨다.
  - 라이선스 문자열을 `vcpkg.spdx.json`과 자동 대조: 반영하지 않았다. Leptonica의 값이 null이고, `copyright` 원문 비교가 새 버전과 새 라이선스를 잡는다.
  - libjpeg-turbo, libpng, zlib, libwebp의 소스 고지: tesseract, leptonica, tiff, openjpeg, giflib과 함께 업스트림 소스를 받아 저작권 문구를 라이선스 원문과 대조했다(scratch `t003/notice-scan.mjs`). 라이선스 원문에 없는 BSD 계열 고지는 LibTIFF, Leptonica, OpenJPEG, GIFLIB의 `source-notices.txt`로 옮겼다. Tesseract의 파일별 문구는 Apache-2.0이다. libjpeg-turbo의 파일별 IJG 문구는 `README.ijg`와 IJG 표기 문장으로 다룬다. libjpeg-turbo SIMD 코드와 zlib는 소스 배포에만 고지를 요구하는 Zlib 라이선스다. libpng와 libwebp는 라이선스 원문 밖의 고지가 없다.
  - 조밀한 8MP 합성 페이지에서 새 동봉본 약 7.0초, 이전 동봉본 약 6.8초: 회귀는 아니다. 느린 PC에서 사이드카의 12초 제한은 확인하지 못했다.
  - `buildTesseract`의 dirty-checkout 경로와 `--list-langs` 검사의 단위 테스트: 추가하지 않았다. 전체 빌드로 확인한다.
- **2차 리뷰 minor 2건: 모두 수용해 고쳤다.**
  - 작업 기록에 1차 리뷰 처리 결과가 없고 근거가 현재와 다름: 이 절을 쓰고, CP-03·CP-04 근거와 `related-code`·`links`를 고쳤다.
  - 기존 번들을 지운 뒤 rename하므로 EPERM이면 빌드가 멈춤: rename을 재시도하도록 고쳤다. 기존 번들을 먼저 지우는 순서는 유지했다. 재시도도 실패하면 빌드가 멈추고, 다음 빌드가 번들을 새로 만들기 때문이다. 파일 하나를 2.5초 잠근 상태에서 약 3.0초 뒤 옮겨졌다.
- **2차 리뷰 확인 필요 항목**
  - vcpkg 바이너리 캐시 경로: 1·2차 수정 후 빌드는 "All requested packages are currently installed"여서 캐시 복원과 저장은 실행되지 않았다. vcpkg는 `--binarysource=clear;default,readwrite` 인자를 받아들였지만, 9개 포트를 새로 빌드한 것은 이 인자를 넣기 전이다. 새 설치 루트로 빌드하면 캐시 경로를 확인할 수 있다.
  - 허용 목록에 `api-ms-win-*`가 없음: 도구 세트가 API set DLL을 직접 import하게 되면 빌드가 멈춘다. 멈추는 쪽이라 안전하며, 도구 세트를 올릴 때 확인한다.
  - 실행 중 `LoadLibrary`로 여는 DLL은 import 표로 잡을 수 없다. OpenCL과 OpenMP를 끈 현재 빌드에는 해당하지 않는다.
  - ADR 0015의 `LicenseRef-*` 서술과 허용 목록이 어긋남: `261204_001`에서 LicenseRef를 감사 파일의 `licenseRefs`로 옮기고 ADR을 고쳤다.
- **3차 리뷰: 새 지적이 없었다.** 2차 지적 2건과 LicenseRef 범위 수정이 Tesseract 경로에서 의도대로 동작함을 리뷰어가 확인했다. 잠금 상태의 rename 재시도도 리뷰어가 따로 재현했다(EPERM 3회 뒤 3,035 ms에 성공). 리뷰어가 선택 사항으로 제안한 `licenseRefs` 정의문을 `THIRD_PARTY_NOTICES.txt`에 싣는 일은 하지 않았다. 같은 항목의 Notices가 가리키는 `licenses\leptonica\source-notices.txt`에 원문이 있다.

## 결정

[ADR 0014](../../../docs/adr/0014-source-built-tesseract.md)에 기록했고 [ADR 0013](../../../docs/adr/0013-audited-tesseract-bundle.md)을 대체했다. Tesseract를 고정한 vcpkg 커밋에서 정적으로 빌드하고, 포트·라이선스 원문·import를 감사 목록과 대조한다. 구성요소 라이선스 판단은 [ADR 0015](../../../docs/adr/0015-dependency-license-gate.md)의 허용 목록을 따른다. 앱 화면과 사이드카 계약이 바뀌지 않아 현재 사양은 갱신하지 않았다.

## 검증

- `node --test "scripts/*.test.mjs"`: stage-tesseract 테스트 13개를 포함해 20개 통과
- `npm test`: 화면 테스트 34개와 스크립트 테스트 20개 통과
- `npm run check`: 통과
- 변형 검사: Tesseract 감사의 정의 무시를 포함해 리뷰 수정 뒤의 변형을 모두 테스트가 잡았다.
- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows.ps1`: 종료 코드 0
  - Veilkit_0.1.0_x64-setup.exe 29.28 MiB, SHA256 F0DD3BAD7F848E53D5C715B2DCDE2ED72D567230446CF772CB7FD5BD4E576717
  - `installer.nsi`의 `sidecar\tesseract` 항목 19개, DLL 0개
  - 스테이징한 라이선스 15개가 저장소 원문과 바이트 단위로 같다.
  - `tesseract.exe`는 KERNEL32.dll과 WS2_32.dll만 불러오고, SHA-256이 OCR을 비교한 빌드와 같다.
- OCR: CP-04의 PNG·JPEG·TIFF·WebP 합성 이미지와 한글 합성 이미지 비교, 사이드카 `media.recognize` 실행
- 확인하지 못한 항목
  - 개발 도구가 없는 깨끗한 PC에서의 실행. 수동 작업 `261201_005`의 Windows Sandbox 점검으로 남아 있다.
  - 이전 시험판 위 같은 버전 재설치(`261204_003`)
  - vcpkg 바이너리 캐시의 복원과 저장

## 재개 메모

완료. 재설치 잔여 파일, LZW 광고 조항, 허용 라이선스 고지 모으기는 `261204_003`에서, 깨끗한 PC 확인은 수동 작업 `261201_005`(Windows Sandbox 점검)에서 다룬다.
