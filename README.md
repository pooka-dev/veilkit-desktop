# Veilkit Desktop

[veilkit](https://github.com/pooka-dev/veilkit-oss)의 가리기와 복원을 직접 시험해 보는 데스크톱 앱입니다. 텍스트를 붙여넣으면 개인정보를 바로 탐지하고, 키셋 ID와 함께 가린 결과를 보여 줍니다. LLM 답변처럼 토큰이 섞인 텍스트는 키셋을 자동으로 찾아 복원합니다. 저장하는 키셋은 기기에서 암호화합니다. 앱의 파일 검토와 복원은 로컬에서 실행됩니다.

초기 개발 단계(`0.x`)입니다. 텍스트, 단일 파일, 폴더 벌크 가리기·복원과 저장소 상태 화면을 제공합니다. 진행 중인 범위는 [작업 목록](agent-work/2611-veilkit-desktop/README.md)에 있습니다.

## 지원 환경

| 항목 | 값 |
| --- | --- |
| OS | macOS 13 이상 Apple Silicon, Windows 11 x64 시험 빌드 |
| 셸 | Tauri 2 (macOS WKWebView / Windows WebView2) |
| 엔진 | veilkit (Python 3.12 사이드카) |

## 준비

Xcode Command Line Tools, Node.js 24, Rust, uv가 필요합니다. 개발과 설치본은 `sidecar/uv.lock`에 고정된 VeilKit 릴리스 휠을 사용합니다. 현재 엔진은 VeilKit 0.2.0입니다. [uv](https://docs.astral.sh/uv/) · [VeilKit 0.2.0](https://github.com/pooka-dev/veilkit-oss/releases/tag/v0.2.0)

```sh
brew install rust uv          # 필요한 경우
npm install
uv sync --project sidecar --locked  # sidecar/.venv에 Python 3.12와 veilkit 설치
```

## 실행

```sh
npm run dev
```

첫 실행에서 32바이트 키를 만들어 macOS 키체인(`io.github.pooka-dev.veilkit-desktop`, 계정 `keyset-store-key`)에 저장하고, `~/Library/Application Support/io.github.pooka-dev.veilkit-desktop/keysets.sqlite3`에 암호화된 키셋 저장소를 만듭니다. 개발 빌드는 다시 빌드할 때마다 키체인 접근을 확인하는 창이 뜰 수 있습니다.

키체인과 실제 프로필을 건드리지 않으려면 디버그 빌드에서 임시 프로필을 지정합니다. 이 경우 키는 실행하는 동안만 유지됩니다.

```sh
VEILKIT_TEST_PROFILE="$(mktemp -d)/profile" npm run dev
```

왼쪽 **설정** 또는 `⌘,`에서 테마, 설정 메뉴 위치, 텍스트 자동 탐지와 세션 사전, XLSX·CSV 기본값을 관리합니다. 상단 연결 상태를 누르면 설정의 **저장소·엔진**이 열립니다. [설정 사양](docs/specs/pages/settings.md)

**파일 → AI용 텍스트**에서 PDF·PNG·JPEG를 가명화하고 직접 편집한 뒤 공유할 텍스트를 복사합니다. 페이지의 배치가 중요하면 **레이아웃 유지 · JPEG**를 선택합니다. macOS의 복원 가능한 PDF·PNG 가림은 **파일 가리기**에서 실행합니다. [AI용 문서 준비](docs/specs/pages/ai-payload.md) · [가림 영역 검토](docs/specs/pages/media-review.md)

## 검증

```sh
uv run --project sidecar python -m unittest discover -s sidecar/tests
uvx ruff@0.15.1 check sidecar && uvx ruff@0.15.1 format --check sidecar
npm run check
npm test                                            # 화면 테스트는 실제 사이드카를 실행합니다
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml     # 사이드카 왕복과 재시작을 포함합니다
```

화면 테스트와 Rust 테스트는 `sidecar/.venv`가 필요하므로 `uv sync --project sidecar`를 먼저 실행합니다.

파일 작업대를 개발 모드에서 사용하거나 단일 파일 사이드카를 검증하려면 Office·PNG·PDF 파일 extras와 CSV·Markdown 네이티브 휠도 설치합니다.

```sh
uv sync --project sidecar --locked --extra files
uv run --project sidecar --locked --extra files python -m unittest discover -s sidecar/tests
```

실제 macOS 키체인 검증은 잠금 해제된 로그인 세션에서 별도로 실행합니다. 시험용 서비스 이름과 임시 저장소를 사용합니다.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked restores_after_reopening_with_a_real_keychain_entry -- --ignored
```

## 로컬 설치본 빌드

Apple Silicon macOS에서 `npm run build`를 실행하면 앱에 CPython과 텍스트·파일 사이드카 의존성을 동봉하고 `.app`과 `.dmg`를 생성합니다. 빌드는 `sidecar/uv.lock`으로 다운로드한 릴리스 휠의 해시를 검증합니다. 로컬 검증용 임시 서명이 적용됩니다. Tauri의 기본 출력은 `src-tauri/target/release/bundle/`입니다.

### Windows 11 x64 시험 설치본

빌드 PC에 Node.js 24 x64, Rust stable MSVC 툴체인, uv, Visual Studio Build Tools의 **Desktop development with C++** 및 Windows SDK, Microsoft Edge WebView2 Evergreen Runtime을 준비합니다. Rust, uv, Tesseract는 winget으로 설치할 수 있습니다. winget으로 설치한 뒤에는 새 PowerShell 창을 열어야 `PATH`가 반영됩니다. 아래 명령은 `veilkit-desktop`에서 실행합니다.

```powershell
winget install -e --id Rustlang.Rustup
winget install -e --id astral-sh.uv
winget install -e --id UB-Mannheim.TesseractOCR
```

1. [Tesseract Windows 설치 안내](https://github.com/tesseract-ocr/tessdoc/blob/main/Installation.md)의 x64 배포본을 설치합니다. 설치할 때 한국어를 선택합니다. winget으로 설치하면 영어 데이터만 들어가므로 [Tesseract 언어 데이터](https://github.com/tesseract-ocr/tessdata_fast)의 `kor.traineddata`를 관리자 권한으로 `C:\Program Files\Tesseract-OCR\tessdata`에 넣습니다. 같은 폴더에 `eng.traineddata`도 있어야 합니다.
2. PowerShell에서 아래 명령을 실행합니다. 기본 설치 경로가 다르면 `-TesseractRoot 'C:\Tools\Tesseract-OCR'`를 붙입니다. 스크립트는 Tesseract 설치 경로의 DLL과 한영 데이터, 최상위 또는 `doc\` 폴더의 라이선스 고지 파일을 함께 배치합니다. 고지 파일이 없으면 빌드를 멈춥니다. UB Mannheim 배포본에는 Tesseract 자체의 `LICENSE`만 있고, 함께 들어가는 서드파티 DLL의 고지 파일은 없습니다. 외부 배포 전에 이 고지 파일을 보완해야 합니다. Tesseract 없이 디지털 PDF만 먼저 확인하려면 `-WithoutBundledOcr`를 붙입니다.

```powershell
rustup target add x86_64-pc-windows-msvc
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

설치본과 SHA-256은 실행 끝에 표시합니다. 출력 경로는 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*-setup.exe`입니다. 설치본에는 CPython과 파일 의존성, Windows OCR 워커가 포함됩니다. 기본 빌드는 Tesseract와 한영 데이터를 같이 패키징합니다. 디지털 전용 빌드도 해당 PC 기본 설치 경로의 Tesseract 모델을 사용합니다.

#### 설치 PC 요구사항

- Windows 11 x64에서 실행합니다. WebView2는 Windows 11에 기본으로 들어 있습니다. 설치본은 WebView2를 설치하지 않으므로, WebView2가 없는 PC에는 [Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)을 먼저 설치합니다.
- Python과 Visual C++ 재배포 패키지를 따로 설치하지 않아도 됩니다. 기본 빌드에는 Tesseract도 들어 있습니다. `-WithoutBundledOcr` 빌드는 설치 PC의 Tesseract를 사용합니다. 앱 실행 파일과 OCR 워커는 Visual C++ 런타임을 정적으로 링크하고 Windows 기본 구성요소만 사용합니다. 동봉한 Python은 자신의 런타임 DLL을 함께 담고 있습니다.
- 사용자 계정 단위로 `%LOCALAPPDATA%\Veilkit`에 설치되며 관리자 권한이 필요 없습니다. 무인 설치는 `Veilkit_0.1.0_x64-setup.exe /S`로 실행합니다. 제거는 같은 폴더의 `uninstall.exe`로 합니다.
- 시험 설치본은 코드 서명이 없어 SmartScreen 경고가 표시됩니다. **추가 정보 → 실행**을 선택합니다.

Windows 시험판의 파일 작업대는 PDF·PNG·JPEG를 지원합니다. 텍스트 작업대와 Windows 자격 증명 관리자 기반 로컬 키셋을 포함합니다. Office와 벌크, 복원 가능한 원본 형식의 파일 가리기는 macOS에서 제공합니다. Windows 네이티브 OCR 워커는 MSIX 패키지 ID가 있는 환경에서 실행할 수 있고, 이 NSIS 설치본은 Tesseract를 사용합니다. [Windows OCR 패키지 요구사항](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr)

#### 설치 후 확인

합성 이메일이 있는 디지털 PDF를 열고 텍스트 레이어 표시와 일관된 토큰을 확인합니다. 한영 문자가 들어간 스캔 PDF와 PNG를 열고 OCR 결과 및 응답 복원을 확인합니다. 레이아웃 모드에서 수동 가림 영역을 추가하고 페이지를 확인한 뒤 JPEG를 저장합니다. 결과의 긴 변이 1024px 이하인지, 원문이 상자 안에 남았는지, 같은 이름으로 덮어쓰기가 거부되는지 확인합니다.

## Claude Code와 함께 쓰기

이 앱은 네트워크를 쓰지 않으며 Claude Code와 직접 연결되지 않습니다. Claude Code의 요청을 가리는 로컬 게이트웨이와 화면 복원 훅은 [VeilKit의 Claude Code 연동](https://github.com/pooka-dev/veilkit-oss/blob/develop/integrations/claude-code/README.md)에 macOS·Linux·Windows 절차와 함께 있습니다. VeilKit 0.2.1까지의 게이트웨이는 Claude Code가 도구를 쓴 다음 요청을 502로 거부합니다. 도구를 쓰는 대화에는 그 이후 릴리스나 develop 브랜치의 게이트웨이를 사용합니다.

## 구조

| 경로 | 내용 |
| --- | --- |
| [`app/`](app/) | React 19, Vite, Tailwind v4 화면. pooka 디자인 토큰을 사용합니다. |
| [`src-tauri/`](src-tauri/) | 창, 클립보드, 키체인, 사이드카 실행과 요청 중계 |
| [`sidecar/`](sidecar/) | 표준 입출력 JSON-RPC로 veilkit을 실행하는 Python 패키지 |
| [`docs/specs/`](docs/specs/README.md) | 현재 동작 사양 |
| [`docs/adr/`](docs/adr/README.md) | 셸, IPC, 키 보관, 디자인 토큰 결정 |
| [`agent-work/`](agent-work/README.md) | 작업과 체크포인트 |

화면은 Rust 셸의 `rpc` 명령으로 허용된 사이드카 메서드만 호출합니다. 사이드카는 로컬 포트를 열지 않습니다. [사이드카 계약](docs/specs/modules/sidecar-rpc.md) · [시작과 재시작 흐름](docs/specs/flows/sidecar-lifecycle.md)

## 라이선스

MIT. pooka에서 가져온 디자인 토큰과 컴포넌트, 번들한 글꼴의 고지는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있습니다.
