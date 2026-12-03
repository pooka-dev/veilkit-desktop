# ADR-0013 Windows 설치본에 감사한 Tesseract 실행 파일만 동봉

- **Status** Superseded by [0014](0014-source-built-tesseract.md)
- **Date** 2026-12-03
- **Refs** `261203_002_tesseract-third-party-notices`
- **Supersedes** 없음

## Context

[ADR 0011](0011-local-ai-file-payload.md)에 따라 Windows NSIS 시험판은 Tesseract와 한영 언어 데이터를 동봉한다. 이전 빌드는 UB Mannheim 설치 경로의 DLL 51개를 모두 복사했지만, 함께 넣은 고지는 Tesseract 자체의 `doc\LICENSE`뿐이었다. 51개 중 25개는 `text2image` 같은 학습 도구만 쓰는 pango, cairo, glib, ICU 등이고 대부분 LGPL이다. 같은 이름의 배포본이라도 DLL 구성과 버전이 바뀔 수 있으므로, 빌드 시점에 동봉 파일과 고지가 맞는지 확인할 근거가 필요하다.

## Decision

- `tesseract.exe`와 실행할 때 불러오는 DLL 26개만 동봉한다. 목록은 PE import를 따라 구했다. 빌드는 Windows 시스템 폴더만 `PATH`에 둔 채 동봉본을 실행해, 빠진 DLL이 없는지 확인한다.
- 동봉 파일 29개(`tesseract.exe`, DLL 26개, 한영 데이터 2개)의 SHA-256과 구성요소, 버전, 라이선스, 소스 위치는 `third_party/tesseract-windows/components.json`에 둔다. 버전 태그에서 받은 라이선스 원문과 NOTICE, 소스 파일 머리말의 고지는 `licenses/`에 둔다. 복사한 파일이 하나라도 다르거나 원문이 빠지면 빌드를 멈춘다.
- 설치본의 `sidecar\tesseract`에 `licenses\`와, 목록에서 생성한 `THIRD_PARTY_NOTICES.txt`를 넣는다.
- 기준 배포본은 UB Mannheim Tesseract 5.4.0.20240606 x64다. 다른 배포본을 쓰려면 같은 방식으로 다시 감사해 목록을 갱신한다.

## Alternatives

| 검토한 선택 | 판단 근거 |
| --- | --- |
| DLL 51개를 모두 동봉하고 전부 고지 | 쓰지 않는 LGPL 구성요소의 고지와 소스 제공 의무만 늘고 설치본이 약 44 MiB 커진다. |
| 빌드할 때 라이선스 원문을 내려받기 | 빌드가 네트워크에 의존하고, 내려받은 원문이 동봉 바이너리와 맞는지 확인할 수 없다. |
| 파일 이름만 확인하고 해시는 확인하지 않기 | 배포본이 바뀌어도 이전 버전과 고지가 남아 틀린 고지를 배포할 수 있다. |
| Tesseract와 의존성을 직접 빌드 | JBIG-KIT를 뺀 LibTIFF를 만들어 GPL 구성요소를 없앨 수 있지만, 툴체인과 보안 갱신을 직접 맡아야 해 이 작업 범위를 넘는다. |

## Consequences

- 설치본의 Tesseract DLL이 51개에서 26개로, 158 MiB에서 114 MiB로 줄어든다. 동봉 파일마다 출처, 버전, 라이선스 원문이 설치 폴더에 있다.
- Tesseract를 올리려면 DLL 목록, 버전, 라이선스, 해시를 다시 감사해야 한다. 다른 배포본을 `-TesseractRoot`로 넘기면 빌드가 멈춘다.
- JBIG-KIT 2.1(GPL-2.0 이상)과 GNU libiconv 1.17(LGPL-2.1 이상)은 고지와 별도로 소스를 받을 수 있어야 한다. LibTIFF가 JBIG-KIT를 `tesseract.exe` 프로세스에 함께 불러오므로, GPL이 이 프로그램 전체를 하나의 결합 저작물로 볼 수 있다. 그러면 소스 제공 범위가 동봉한 구성요소 전체로 넓어진다. 앱은 `tesseract.exe`를 별도 프로세스로 실행하고 링크하지 않는다. 외부 배포 전에 범위와 제공 방식을 정한다(`261203_003_tesseract-gpl-source`).
