---
id: "261203_001_windows-clean-install"
date: "2026-12-03"
task: "Windows 설치본의 외부 런타임 제거와 빌드 안내 보완"
epic: "misc"
status: done
completed-at: "2026-12-03"
related-code: [scripts/stage-sidecar.mjs, README.md, app/src/test/sidecar-bridge.ts, app/src/features/text/text-flow.test.tsx]
spec: "none: 앱 화면과 사이드카 동작 변경 없음"
adr: "none: ADR 0011 범위 안의 빌드 세부"
review: "passed (2026-12-03, rounds 5)"
links: [agent-work/manual-task/261201_005_windows-ai-payload-smoke.md]
---

# Windows 설치본의 외부 런타임 제거와 빌드 안내 보완

## 목표

개발 도구가 없는 Windows 11 PC에서 설치본만으로 앱과 OCR이 동작하게 한다. 실제 Windows 빌드에서 막힌 단계를 README에 반영한다.

## 범위

- `windows-ocr.exe`의 Visual C++ 런타임 의존 제거
- winget으로 설치한 UB Mannheim Tesseract의 `doc\` 고지 파일 인식
- README의 Windows 빌드 준비, 설치 PC 요구사항, Claude Code 연동 안내
- README 검증 명령 중 Windows에서 실패하던 화면 테스트(`npm test`)의 사이드카 브리지

앱 화면, 사이드카 RPC, 키 보관은 바꾸지 않는다. Windows Sandbox에서 하는 깨끗한 PC 확인은 수동 작업 `261201_005`에 남긴다.

## Acceptance

- [x] 설치본의 exe·dll·pyd가 번들 파일과 Windows 기본 DLL만 참조한다.
- [x] `-TesseractRoot` 없이 winget 기본 경로의 Tesseract로 빌드가 끝나고 고지 파일이 함께 들어간다.
- [x] README가 빌드 PC 준비와 설치 PC 요구사항, Claude Code 연동 위치를 안내한다.
- [x] README의 검증 명령이 Windows에서 모두 통과한다.

## 체크포인트

- [x] CP-01 `windows-ocr`를 정적 C 런타임으로 빌드한다
  - 근거: `scripts/stage-sidecar.mjs`의 cargo 빌드가 기존 `CARGO_ENCODED_RUSTFLAGS` 또는 `RUSTFLAGS` 뒤에 `-Ctarget-feature=+crt-static`을 붙인다. 처음에는 `--config`로 넣었지만, `RUSTFLAGS`가 설정되면 무시되어 리뷰에서 바꿨다. `RUSTFLAGS=-Cdebuginfo=0`으로 전체 빌드해 워커가 다시 컴파일된 것을 확인했고, 결과물에도 VC 런타임 import가 없었다 (설치본 SHA-256 `FB94E8C9…A2211B`). 변경 전 `dumpbin /dependents windows-ocr.exe`에 `vcruntime140.dll`이 있었고 같은 폴더에 사본이 없었다. 변경 후 kernel32·ntdll·combase·oleaut32·api-ms-win-core만 남았다. 최신 빌드의 exe·dll·pyd 116개 전수 검사에서 번들과 System32 밖 의존 0건, VC 런타임 미도달 0건.
- [x] CP-02 Tesseract `doc\` 고지 파일을 배치한다
  - 근거: `winget install UB-Mannheim.TesseractOCR`(5.4.0.20240606)은 `LICENSE`를 `doc\`에 둔다. 변경 전 기본 경로 빌드가 "Tesseract directory must include its redistribution notices"로 실패했다. 변경 후 `build-windows.ps1`를 옵션 없이 실행해 성공했고 `.sidecar-bundle\tesseract\doc\LICENSE`가 배치됐다. 설치본 SHA-256 `86350E5D…A7661B`.
- [x] CP-03 README Windows 절을 갱신한다
  - 근거: `README.md`에 winget 준비 명령, 한국어 데이터 위치, `doc\` 고지 파일, 설치 PC 요구사항(WebView2, VC++ 불필요, 사용자 단위 설치, `/S`, SmartScreen), Claude Code 연동 안내를 추가했다. 설치 후 `%LOCALAPPDATA%\Veilkit`에서 앱·WebView2·사이드카 실행, 동봉 Python의 가리기·복원과 한영 OCR을 확인했다.
- [x] CP-04 화면 테스트를 Windows에서 실행한다
  - 근거: 변경 전 `npm test`가 Windows에서 "Run `uv sync --project sidecar`"로 실패했다. 브리지가 `.venv/bin/python`과 `PATH=/usr/bin:/bin`만 썼기 때문이다. 이제 Windows에서는 `.venv/Scripts/python.exe`를 쓰고, 셸(`src-tauri/src/sidecar.rs`)이 넘기는 `SystemRoot`·`ProgramFiles`·`ProgramW6432`·`TEMP`·`TMP`를 넘긴다. Node(libuv)는 Windows 필수 변수를 추가로 채운다. 경로 수정 뒤 `stop()`의 임시 폴더 삭제가 간헐적으로 `EPERM`을 냈다(8회 중 3회). venv의 `python.exe`는 실제 인터프리터를 자식으로 띄우는 uv 런처다. 런처의 `exit` 직후에는 인터프리터의 작업 디렉터리인 임시 폴더가 잠시 잠겨 있을 수 있다. Node 24.12의 `rmSync`는 `maxRetries`를 줘도 `EPERM`에서 1 ms 만에 실패했다(별도 재현). 반면 `fs/promises`의 `rm`은 1.5초 잠금을 기다려 2.1초 뒤 지웠다. 그래서 `restart()`와 `stop()`이 함께 쓰는 `halt()`는 공유 파이프가 닫히는 `close`를 기다린다. 이미 종료된 자식이면 기다리지 않는다. `stop()`은 Windows에서만 `rm`을 `maxRetries` 10, `retryDelay` 100으로 다시 시도한다. 수정 뒤 `npm test` 연속 34/34 통과. 최종 형태로 5회 돌렸고, 앞선 재시도 형태로는 12회 돌렸다(그중 4회는 VeilKit 전체 테스트와 동시 실행). 남은 `veilkit-screen-*` 폴더는 0개였다. macOS·Linux 경로와 환경은 그대로다.
- [x] CP-05 독립 리뷰를 마친다
  - 근거: 새 컨텍스트 리뷰 5회. 1차: Tesseract 서드파티 DLL 고지 누락(major)은 `261203_002`로 이월하고 README에 명시했다. VeilKit 버전 문구(major)는 0.2.1까지 실패한다고 고쳤다. `RUSTFLAGS`가 있으면 `+crt-static`이 빠지는 문제와 README 표현 범위(minor)는 수정했다. 2차: cargo 설정 파일의 rustflags가 덮이는 점(minor)은 워커에 필요한 설정이 없어 주석으로 명시했다. 3차: 차단 결함 없음. 4차는 화면 테스트 브리지를 리뷰했고 minor 4건이 나왔다. Windows 환경 주석(Node가 필수 변수를 추가함), 잠금 원인 주석(저장소가 아니라 작업 디렉터리), POSIX에도 적용되던 재시도는 수정했다. `restart()`가 이미 종료된 자식에서 멈추는 문제도 `halt()`로 고쳤다. 비정상 종료 시 대기 요청 처리는 기존 동작이고 테스트가 시간 초과로 실패하므로 이월했다(예외 케이스). 5차: 새 결함 없음. 실제 브리지로 엣지 시나리오 10개(외부 kill 직후, 스스로 종료 뒤 stop·restart, stop 중복·동시 호출, 요청 진행 중 stop)를 확인했다.

## 최종 사양

- Windows 빌드는 `windows-ocr.exe`의 Visual C++ 런타임을 정적으로 링크한다. 기존 `CARGO_ENCODED_RUSTFLAGS` 또는 `RUSTFLAGS`가 있으면 그 뒤에 `+crt-static`을 붙인다.
- Tesseract 고지 파일은 설치 경로 최상위와 `doc\`에서 찾고, 폴더 구조를 그대로 `sidecar\tesseract`에 배치한다. 고지 파일이 하나도 없으면 빌드를 멈춘다.
- README는 winget 준비 명령, 설치 PC 요구사항, Claude Code 연동 위치를 안내한다.
- 화면 테스트 브리지는 Windows에서 venv의 `Scripts/python.exe`를 셸이 넘기는 변수로 실행한다. 사이드카의 파이프가 닫힐 때까지 기다린 뒤 임시 폴더를 지운다.

## 예외 케이스

- 빌드 환경에 cargo 설정 파일 rustflags가 있어도 워커 빌드에는 적용되지 않는다. 워커에는 필요하지 않다.
- UB Mannheim 배포본의 서드파티 DLL 고지는 아직 들어가지 않는다. 외부 배포 전에 `261203_002`에서 보완한다.
- 개발 도구가 없는 PC에서의 실행 확인은 수동 작업 `261201_005`의 Windows Sandbox 점검으로 남아 있다.
- Windows에서 화면 테스트의 임시 폴더가 약 5.5초(재시도 10회) 넘게 잠겨 있으면 해당 테스트를 실패로 보고한다. macOS·Linux에서는 재시도하지 않는다.
- 브리지는 사이드카가 비정상 종료해도 대기 중인 요청을 실패시키지 않는다. 기존 동작 그대로다. 예를 들어 venv의 기본 Python이 지워졌으면 `init`가 hook 시간 초과(10초)로 실패하고, 원인 메시지는 나오지 않는다. 테스트가 잘못 통과하지는 않는다. 종료 시 거부로 바꾸면 재시작 테스트에서 진행 중인 요청의 결과가 달라지므로 이번 범위에서 바꾸지 않았다.
- 사이드카가 stdio를 상속하는 하위 프로세스를 띄우면, `halt()`는 그 프로세스가 끝날 때까지 기다린다. 현재 유일한 호출인 `media.py`의 OCR 실행은 stdio를 모두 리다이렉트한다. 화면 테스트를 파일 OCR까지 넓힐 때 이 조건을 다시 확인한다.
- macOS·Linux의 `npm test`는 이 작업에서 실행하지 못했다. 코드상 인터프리터 경로와 환경은 이전과 같다. 확인 명령은 macOS에서 `uv sync --project sidecar && npm test`다.

## 결정

정적 링크 방식과 고지 파일 위치는 ADR 0011(Windows NSIS 시험 배포, Tesseract 동봉) 범위 안의 빌드 세부라 새 ADR을 만들지 않았다. 앱 화면과 사이드카 동작이 바뀌지 않아 현재 사양도 바꾸지 않았다.

## 검증

- `node --check scripts/stage-sidecar.mjs` 통과.
- 옵션 없이 `build-windows.ps1` 빌드 성공(winget Tesseract 기본 경로). `RUSTFLAGS=-Cdebuginfo=0`으로도 빌드 성공.
- exe·dll·pyd 116개의 `dumpbin /dependents` 검사에서 번들과 System32 밖 의존 0건.
- `%LOCALAPPDATA%\Veilkit`에 `/S`로 설치한 뒤 앱, WebView2, 사이드카가 실행되고 10초 뒤에도 유지됐다. 동봉 Python으로 합성 값 가리기·복원과 한영 OCR을 확인했다.
- README 검증 명령 전체(Windows 11, 2026-12-03): `git diff --check`, `uv sync --project sidecar --locked`, 사이드카 unittest, `ruff check`·`ruff format --check`(0.15.1), `npm run check`, `npm test`(34/34), `cargo fmt --check`·`cargo clippy -D warnings`(src-tauri, windows-ocr), `cargo test`(src-tauri) 모두 통과.

## 재개 메모

없음.
