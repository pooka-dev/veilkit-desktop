# ADR-0005 Apple Silicon 설치본에 격리된 CPython 동봉

- **Status** Accepted
- **Date** 2026-11-29
- **Refs** `261128_007_packaging`

VeilKit 휠을 가져오는 방식은 [ADR 0012](0012-veilkit-release-wheel.md)에 따라 바뀌었다. 격리 CPython을 동봉하는 결정에는 계속 이 기록을 적용한다.

## 배경

개발 모드는 형제 `veilkit-oss` 체크아웃과 `sidecar/.venv`를 쓴다. macOS 설치본은 설치 위치가 바뀌거나 개발 도구가 없어도 같은 표준 입출력 계약으로 사이드카를 시작해야 한다.

## 결정

- macOS Apple Silicon용 CPython 3.12.12를 uv로 확보하고 Tauri 앱의 `sidecar/python` 리소스에 넣는다.
- CPython 표준 라이브러리를 복사할 때 관리 인터프리터의 전역 `site-packages`는 제외한다. 빈 위치에 `sidecar/uv.lock`의 레지스트리 의존성을 해시 검증 후 설치한다. veilkit과 사이드카는 소스 사본에서 휠을 빌드해 편집 가능 설치 없이 넣는다.
- Rust는 릴리스에서 Tauri 리소스 경로로 실행 파일을 찾는다. 실행 환경을 비우고 CPython 격리 모드와 바이트코드 파일 생성 금지 옵션을 쓴다.
- `npm run build`는 로컬 검증용 임시 서명을 적용한다. 외부 배포용 서명·공증은 별도 작업이다.

## 검토한 대안

| 대안 | 판단 근거 |
| --- | --- |
| 사용자 Python이나 개발 가상환경 재사용 | 설치 환경과 개발 체크아웃 위치에 따라 실행 결과가 달라진다. |
| PyInstaller 실행 파일로 배포 | 표준 입출력 계약은 유지되나 네이티브 휠을 추가할 때 별도의 모듈·동적 라이브러리 수집 절차가 생긴다. |

## 영향

- 설치본은 세션 사전의 `pyahocorasick` 의존성, Office extras와 CSV·Markdown용 네이티브 휠을 함께 넣는다. 선택형 XLSX umya 엔진은 개발 환경에 해당 휠이 설치된 경우 사용할 수 있다.
- 릴리스가 사용하는 veilkit 소스는 빌드 시점의 형제 체크아웃이다. CI나 배포 빌드에서 어떤 커밋을 가져올지는 작업에 남겨 둔다.
