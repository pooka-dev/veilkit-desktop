# ADR-0014 Windows 설치본의 Tesseract를 GPL·LGPL 없이 소스에서 빌드

- **Status** Accepted
- **Date** 2026-12-03
- **Refs** `261203_003_tesseract-gpl-source`
- **Supersedes** [0013](0013-audited-tesseract-bundle.md)

## Context

[ADR 0013](0013-audited-tesseract-bundle.md)은 UB Mannheim Tesseract 5.4.0 배포본에서 `tesseract.exe`와 DLL 26개를 골라 해시를 고정해 동봉했다. 이 배포본은 MSYS2 mingw-w64 빌드여서 GPL 계열 구성요소가 셋 들어 있다.

- LibTIFF가 불러오는 JBIG-KIT(GPL-2.0 이상)
- libarchive가 불러오는 GNU libiconv(LGPL-2.1 이상)
- GCC 런타임(GPL-3.0 이상, 런타임 예외 적용)

JBIG-KIT가 `tesseract.exe`와 같은 프로세스에 들어가므로, 소스 제공 의무가 동봉한 구성요소 전체로 넓어질 수 있었다. 2026-12-03에 담당자는 GPL·LGPL 구성요소를 모두 쓰지 않기로 정했다. 배포본의 링크 구성은 바꿀 수 없으므로 직접 빌드해야 한다. 사이드카는 정규화한 PNG만 Tesseract에 넘기므로, 동봉본은 PNG만 읽을 수 있으면 된다.

## Decision

- `tesseract.exe`는 vcpkg로 소스에서 빌드한다. `third_party/tesseract-windows/components.json`에 vcpkg 커밋을 고정하고, 빌드는 그 커밋만 받아 쓴다. 포트 버전과 소스 해시는 이 커밋이 정한다.
  - vcpkg는 빌드 PC의 `VCPKG_*`·`X_VCPKG_*` 환경 변수 없이 실행한다. 다른 프로젝트용 overlay 포트나 바이너리·자산 소스가 끼어들지 못하게 하려는 것이다. 바이너리 캐시는 로컬 기본 위치만 쓴다. vcpkg 메트릭은 항상 끈다(`VCPKG_DISABLE_METRICS=1`, `--disable-metrics`, 처음 받을 때 `bootstrap.ps1 -disableMetrics`). 2026-12-04 담당자 요청이다(`261204_004`).
- `third_party/tesseract-windows/vcpkg.json`은 tesseract, leptonica, tiff의 기본 기능을 모두 끈다.
  - 빠지는 것: curl, libarchive(libiconv·OpenSSL 포함)
  - LibTIFF는 vcpkg 포트의 기본값에 따라 JBIG 없이 빌드된다.
  - tesseract 포트는 leptonica를 기본 기능째 요구한다. 따라서 매니페스트에서 꺼도 Leptonica의 GIF·JPEG 2000·WebP 지원과 GIFLIB, OpenJPEG, libwebp가 남는다. 이 셋은 MIT와 BSD 라이선스여서 그대로 둔다.
  - 남는 구성요소: Tesseract, Leptonica, libjpeg-turbo, libpng, LibTIFF, zlib, GIFLIB, OpenJPEG, libwebp. 라이선스는 Apache-2.0, MIT, BSD 계열과 IJG, libpng, libtiff, Zlib 같은 허용 라이선스뿐이다.
- 각 포트가 설치하는 라이선스 파일은 하나다. 컴파일되는 소스 파일에 그 파일에 없는 저작권 고지가 있으면, 고정한 버전의 소스에서 옮겨 `licenses/<port>/source-notices.txt`로 함께 동봉한다.
  - 해당 포트는 LibTIFF, Leptonica, OpenJPEG, GIFLIB이다.
  - Leptonica의 `encoding.c`는 zlib 형식의 별도 허가 문구를 쓰고, `rbtree.c/.h`는 CC0-1.0 코드에서 왔다. 그래서 라이선스 식은 `BSD-2-Clause AND LicenseRef-Leptonica-encoding AND CC0-1.0`이다.
  - LibTIFF의 LZW 코드는 UC Berkeley 고지(BSD-4.3TAHOE)를 따르므로, 출처 문구를 목록의 `attribution`에 적는다.
- triplet `x64-windows-static-release`로 정적 라이브러리와 정적 MSVC 런타임을 링크한다. 설치본의 `sidecar\tesseract`에는 DLL 없이 `tesseract.exe` 하나와 한영 데이터, 고지만 들어간다. GCC 런타임도 빠진다.
- 빌드는 다음 경우에 멈춘다.
  - 설치된 포트 집합이나 버전이 목록과 다를 때
  - 목록의 라이선스가 [ADR 0015](0015-dependency-license-gate.md)의 허용 목록만으로 이루어진 선택지를 두지 않을 때
  - vcpkg가 설치한 라이선스 원문(`share/<port>/copyright`)이 저장소의 `licenses/<port>/copyright`와 다를 때
  - `tesseract.exe` 옆에 DLL이 있을 때
  - `tesseract.exe`가 직접 또는 지연 로딩으로 불러오는 DLL이 Windows 기본 DLL 목록(`stage-tesseract.mjs`의 `windowsLibraries`) 밖에 있을 때. 빌드 PC의 System32에는 Visual C++ 런타임이 있을 수 있다. 그래서 시스템 폴더만 둔 `PATH`로 실행해 보는 것만으로는 동적 CRT를 잡지 못한다.
  - Windows 시스템 폴더만 둔 `PATH`에서 실행되지 않거나 kor·eng를 읽지 못할 때
- 언어 데이터는 tessdata_fast 4.1.0에서 받아, 목록의 SHA-256과 같을 때만 쓴다.

## Alternatives

| 검토한 선택 | 판단 근거 |
| --- | --- |
| ADR 0013을 유지하고 소스를 제공 | JBIG-KIT 때문에 동봉 구성요소 전체의 소스를 제공해야 할 수 있다. 릴리스마다 MSYS2 소스 패키지를 맞춰 보관해야 하고, 담당자가 GPL·LGPL을 쓰지 않기로 정했다. |
| overlay 포트로 Leptonica의 GIF·JPEG 2000·WebP 끄기 | 고정 커밋의 tesseract 포트를 복사해 고쳐야 하고, vcpkg 커밋을 올릴 때마다 원본과 맞춰야 한다. 세 라이브러리는 MIT·BSD 라이선스이고 사이드카는 PNG만 넘긴다. 따라서 빼서 얻는 것은 실행 파일 크기뿐이다. |
| MSYS2 패키지를 다시 조합 | MSYS2의 LibTIFF는 JBIG를 켜고, libarchive는 libiconv를 켠 채 빌드되어 있다. GCC 런타임도 남는다. |
| 빌드한 바이너리를 저장소나 릴리스에 고정 | MSVC 빌드는 비트 단위로 재현되지 않아, 바이너리 해시만으로는 출처를 보일 수 없다. 소스 커밋을 고정하고 빌드 결과를 검사하는 편이 출처와 라이선스를 확인하기 쉽다. |
| Windows 내장 OCR만 사용 | Windows OCR API는 MSIX 패키지 ID가 필요해 이 NSIS 설치본에서는 쓸 수 없다([ADR 0011](0011-local-ai-file-payload.md)). |

## Consequences

- 설치본에 GPL·LGPL 구성요소가 없어져 소스 제공 의무가 생기지 않는다. 동봉 파일은 51개 DLL 중 26개를 넣던 구성에서 실행 파일 하나로 줄어든다.
- Tesseract는 5.4.0에서 5.5.4로 올라간다. 같은 tessdata_fast 4.1.0 모델을 쓴다.
- 빌드 PC에 Git과 네트워크가 필요하고, UB Mannheim 설치는 필요 없다. 첫 빌드는 vcpkg 도구와 소스, 빌드 도구를 내려받아 컴파일하므로 오래 걸린다. 이후에는 vcpkg 바이너리 캐시를 쓴다. vcpkg의 익명 사용 데이터 전송은 빌드 스크립트가 끈다.
- vcpkg 커밋을 올리면 포트 버전과 라이선스 원문을 다시 감사해 `components.json`과 `licenses/`를 갱신해야 한다. 빌드가 차이를 찾아 멈추므로 갱신을 빠뜨릴 수 없다.
- 정적으로 링크한 MSVC 런타임은 Visual Studio 빌드 도구의 재배포 조건을 따른다.
- BSD-4.3TAHOE는 배포와 관련된 문서와 광고 자료에도 UC Berkeley 출처 문구를 요구한다. UC는 1999년에 BSD 파일의 광고 조항을 철회했다. 다만 이 철회가 LibTIFF LZW 코드에 적용되는지는 판단하지 않았다. 지금은 설치본 고지와 `THIRD_PARTY_NOTICES.md`에 문구를 넣었다. 외부 배포 전에 릴리스 자료의 처리를 후속 작업 `261204_003_release-license-notices`에서 정한다.
