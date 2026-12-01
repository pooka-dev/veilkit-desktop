---
entity: flow
name: "sidecar-lifecycle"
code: [src-tauri/src/sidecar.rs, src-tauri/src/keystore.rs, src-tauri/src/profile.rs, src-tauri/src/lib.rs, app/src/lib/useSidecar.ts, scripts/stage-sidecar.mjs]
updated: "2026-12-01"
refs: "261128_001_scaffold, 261128_002_keyset-store, 261128_007_packaging, 261130_004_session-dictionary, 261201_004_ai-payload-windows"
---

# 사이드카 시작·재시작과 키셋 저장소 열기

앱 창이 첫 `capabilities`를 호출하면 셸이 키를 준비하고 사이드카를 시작해 키셋 저장소를 연다. 상단 상태 표시가 `veilkit <버전> · 준비됨`으로 바뀌면 완료된 것이다.

## 참여 개체

| 개체 | 책임 | 관련 사양 |
| --- | --- | --- |
| 화면 (`useSidecar`) | 첫 `capabilities` 호출, 상태 표시, 다시 연결 | [텍스트 작업대](../pages/text-workbench.md), [저장소 화면](../pages/keyset-store.md) |
| Rust 셸 (`Sidecar`) | 프로필 결정, 키 준비, 프로세스 실행·감시, 요청 중계 | [사이드카 계약](../modules/sidecar-rpc.md) |
| OS 자격 증명 저장소 | 32바이트 키 보관. macOS 키체인 또는 Windows 자격 증명 관리자 | [ADR 0003](../../adr/0003-keyset-key-storage.md), [ADR 0011](../../adr/0011-local-ai-file-payload.md) |
| Python 사이드카 | `init`으로 저장소 열기, 요청 처리 | [사이드카 계약](../modules/sidecar-rpc.md) |

## 흐름

1. 앱 시작 시 프로필을 정한다. 기본은 앱 데이터 폴더(`~/Library/Application Support/io.github.pooka-dev.veilkit-desktop`)와 키체인 키다. 디버그 빌드에서 `VEILKIT_TEST_PROFILE`이 있으면 그 폴더와 임시 키를 쓴다.
2. 첫 호출에서 상태가 `starting`이 된다. 앱 데이터 폴더를 만든다. macOS에서는 권한을 0700으로 맞춘다.
3. 키를 준비한다 (아래 규칙). 키체인 확인 창이 뜰 수 있어 별도 스레드에서 실행하고, 성공한 키는 앱 실행 동안 메모리에 둔다.
4. macOS는 개발에서 `sidecar/.venv/bin/python`, 릴리스에서 앱 리소스의 `sidecar/python/bin/python3.12`를 실행한다. Windows는 개발에서 `sidecar/.venv/Scripts/python.exe`, 릴리스에서 앱 리소스의 `sidecar/python/python.exe`를 실행한다. 실행 인자는 `-I -B -X utf8 -m veilkit_sidecar`다. Windows에서는 필요한 시스템 폴더 변수만 전달하고 별도 콘솔을 숨긴다.
5. 첫 요청 `init`으로 base64 키와 저장소 경로를 보낸다. 30초 안에 성공하면 `ready`, 실패하면 `failed`와 오류 코드를 남긴다.
6. 이후 요청은 같은 프로세스로 보낸다. 요청 줄은 쓰기 전용 스레드가 쓰므로, 사이드카가 입력을 읽지 않아 파이프가 가득 차도 호출자와 프로세스 락은 막히지 않는다. 앱을 종료하면 프로세스를 종료한다. 앱이 비정상 종료해도 표준 입력이 닫혀 사이드카가 끝난다.

## 규칙 · 불변조건

| 키체인 | 저장소 파일 | 결과 |
| --- | --- | --- |
| 32바이트 키 있음 | 상관없음 | 그 키를 쓴다 |
| 32바이트가 아닌 항목 | 상관없음 | `KEY_INVALID` |
| 항목 없음 | 없거나 0바이트 | 새 키를 만들어 저장한다 |
| 항목 없음 | 데이터 있음 | `KEY_MISSING`. 새 키를 만들지 않고 저장소를 건드리지 않는다 |
| 접근 실패·거부 | 상관없음 | `KEYCHAIN_UNAVAILABLE` |

- 키는 표준 입력의 `init` 요청으로만 전달한다. 명령줄 인자와 환경 변수에 넣지 않는다. `init` 요청 버퍼는 재할당이 생기지 않도록 크기를 미리 잡고, 셸은 버퍼와 base64 문자열을 쓴 뒤 지운다.
- 프로세스가 끝나면 기다리던 호출은 `SIDECAR_EXITED`를 받고, 다음 호출에서 같은 키로 새로 시작한다.
- 응답이 120초를 넘으면 `SIDECAR_TIMEOUT`을 돌려주고, 그 프로세스가 아직 현재 프로세스라면 종료한다. 같은 프로세스를 기다리던 다른 호출은 `SIDECAR_EXITED`를 받는다. 다음 호출에서 새로 시작한다.
- 해석할 수 없는 응답 줄이 오면 기다리던 호출은 즉시 `SIDECAR_PROTOCOL`을 받고, 다음 호출에서 프로세스를 바꾼다.
- 릴리스 빌드에서 리소스의 실행 파일을 찾을 수 없으면 프로필 준비와 키체인 접근 전에 `SIDECAR_NOT_BUNDLED`로 실패한다.
- 릴리스 리소스에는 암호화·텍스트 사전·PDF·이미지 의존성을 넣는다. macOS에는 DOCX·HWPX·XLSX·CSV·Markdown 어댑터를 추가한다. 관리 인터프리터의 전역 패키지는 복사하지 않는다.
- 개발과 패키징은 `sidecar/uv.lock`에 고정한 같은 VeilKit 릴리스 휠을 설치한다. 패키징은 휠 해시를 확인하고 앱 리소스 안에 설치한다. [ADR 0012](../../adr/0012-veilkit-release-wheel.md)

## 예외 케이스

| 조건 | 동작 | 근거 |
| --- | --- | --- |
| 사이드카가 응답하지 않는 동안 1 MB 요청이 파이프에서 막힘 | 먼저 보낸 호출이 타임아웃되고 락이 풀려 두 호출 모두 5초 안에 끝난다 (테스트에서는 타임아웃 0.5초) | `timeout_recovers_while_a_large_request_is_blocked_on_the_pipe` |
| 응답 줄이 JSON이 아님 | 120초를 기다리지 않고 `SIDECAR_PROTOCOL` | `unreadable_replies_fail_fast_and_replace_the_process` |
| `init` 요청 직렬화 | 버퍼가 재할당되지 않는다 (한글·따옴표·줄바꿈이 든 경로 포함) | `init_line_is_written_without_reallocating` |
| 사이드카를 강제로 종료한 뒤 복원 | 새 프로세스가 같은 키로 저장소를 열어 이전 키셋을 복원한다 | `src-tauri/src/sidecar.rs` `restarts_after_exit_and_keeps_keysets` |
| 런타임이 없음 | 호출이 실패하고 상태가 `failed`, 오류 `SIDECAR_NOT_BUNDLED` | `missing_runtime_is_reported_as_failed_status` |
| 화면이 `init`을 보내려 함 | `METHOD_NOT_ALLOWED` | `commands.rs` `screen_cannot_reach_init_or_unknown_methods` |
| 시작 실패 후 다시 연결 | 저장소 화면의 **다시 연결**이 같은 흐름을 다시 실행한다 | `text-flow.test.tsx` `shows the cause and a retry on the store screen` |
| 앱 창을 종료 | 사이드카 프로세스가 남지 않는다 | 2026-11-28 `npm run dev` 종료 후 `pgrep -fl veilkit_sidecar` 결과 없음 |

## 알려진 한계

- 서명되지 않은 개발 빌드는 다시 빌드할 때마다 키체인 접근 확인 창이 뜰 수 있다.
- 키 백업·내보내기가 없다. 키체인 항목을 지우면 기존 키셋을 복원할 수 없다.
- 같은 식별자의 두 앱(개발 빌드와 설치본)이 첫 실행을 동시에 하면 둘 다 키가 없다고 보고 서로의 키를 덮어쓸 수 있다. 단일 인스턴스 처리는 백로그에 있다.
- 키는 Python 프로세스 메모리에도 있으며 Python에서는 지울 수 없다. 화면이 보내는 일반 요청의 텍스트는 지우지 않는다.
- 기본 자동 테스트는 결정 규칙과 임시 키 경로를 검증한다. 잠금 해제된 macOS에서는 `restores_after_reopening_with_a_real_keychain_entry`를 별도로 실행해 시험용 실키의 생성과 재사용을 확인할 수 있다.

## 근거

- `src-tauri/src/keystore.rs`, `sidecar.rs`, `commands.rs`의 테스트 14개 (`cargo test`)
- 2026-11-28 `VEILKIT_TEST_PROFILE`로 실행한 개발 앱에서 프로필 폴더(0700)와 `keysets.sqlite3`(0600)가 앱 시작 시각에 생성됨을 확인
