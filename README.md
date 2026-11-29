# Veilkit Desktop

[veilkit](https://github.com/pooka-dev/veilkit-oss)의 가리기와 복원을 직접 시험해 보는 macOS 데스크톱 앱입니다. 텍스트를 붙여넣으면 개인정보를 바로 탐지하고, 키셋 ID와 함께 가린 결과를 보여 줍니다. LLM 답변처럼 토큰이 섞인 텍스트는 키셋을 자동으로 찾아 복원합니다. 원문과 키셋은 이 기기의 암호화된 저장소에만 남고, 앱은 네트워크를 사용하지 않습니다.

초기 개발 단계(`0.x`)입니다. 텍스트, 단일 파일, 폴더 벌크 가리기·복원과 저장소 상태 화면을 제공합니다. 진행 중인 범위는 [작업 목록](agent-work/2611-veilkit-desktop/README.md)에 있습니다.

## 지원 환경

| 항목 | 값 |
| --- | --- |
| OS | macOS 13 이상, Apple Silicon |
| 셸 | Tauri 2 (시스템 WKWebView) |
| 엔진 | veilkit (Python 3.12 사이드카) |

## 준비

Xcode Command Line Tools, Node.js 24, Rust, [uv](https://docs.astral.sh/uv/)가 필요합니다. veilkit 소스는 이 저장소와 같은 폴더에 `veilkit-oss`로 체크아웃합니다.

```text
<작업 폴더>/
├─ veilkit-oss/        # https://github.com/pooka-dev/veilkit-oss
└─ veilkit-desktop/    # 이 저장소
```

```sh
brew install rust uv          # 필요한 경우
npm install
uv sync --project sidecar     # sidecar/.venv에 Python 3.12와 veilkit 설치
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

파일 작업대를 개발 모드에서 사용하거나 단일 파일 사이드카를 검증하려면 Office extras와 CSV·Markdown 네이티브 휠도 설치합니다.

```sh
uv sync --project sidecar --locked --extra files
sh scripts/build-file-formats.sh
uv run --project sidecar --locked --extra files python -m unittest discover -s sidecar/tests
```

실제 macOS 키체인 검증은 잠금 해제된 로그인 세션에서 별도로 실행합니다. 시험용 서비스 이름과 임시 저장소를 사용합니다.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked restores_after_reopening_with_a_real_keychain_entry -- --ignored
```

## 로컬 설치본 빌드

Apple Silicon macOS에서 `npm run build`를 실행하면 앱에 CPython과 텍스트·파일 사이드카 의존성을 동봉하고 `.app`과 `.dmg`를 생성합니다. 로컬 검증용 임시 서명이 적용됩니다. Tauri의 기본 출력은 `src-tauri/target/release/bundle/`입니다.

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
