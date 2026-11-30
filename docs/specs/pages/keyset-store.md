---
entity: page
name: "keyset-store"
code: [app/src/features/store/store-view.tsx, app/src/lib/useSidecar.ts, app/src/lib/errors.ts]
updated: "2026-12-01"
refs: "261128_002_keyset-store, 261201_001_settings-page"
---

# 저장소 화면

키셋 저장소 위치, 암호화, 키 위치, veilkit 엔진과 설치된 형식을 확인하고, 시작에 실패했으면 원인을 보고 다시 연결한다.

## 진입과 화면

[설정](settings.md)의 **저장소·엔진** 또는 상단 연결 상태 표시를 누른다. 저장소, 엔진, 형식, 기능 네 구역을 보여 준다.

## 사용 방법

1. **키셋 저장소**에서 파일 위치(선택해 복사할 수 있음), 암호화(AES-256-GCM, 32바이트 키), 키 위치, 상태를 확인한다.
2. **엔진**에서 veilkit과 Python 버전을 확인한다.
3. **형식**과 **기능**에서 설치된 extras와 네이티브 휠을 확인한다. 파일·벌크 화면은 이 값으로 사용할 수 있는 형식을 정한다.
4. 시작에 실패했으면 맨 위에 원인과 오류 코드가 보인다. **다시 연결**로 시작 흐름을 다시 실행한다.

## 상태

| 조건 | 표시 | 가능한 행동 |
| --- | --- | --- |
| 여는 중 | 상태 `여는 중…`, 엔진·형식 `—` | 기다림 |
| 열림 | 상태 `열림`, 버전과 설치 여부 | 없음 |
| 실패 | 원인 안내, 오류 코드, 상태 `열지 못함` | 다시 연결 |
| 임시 프로필 (디버그) | 키 위치 `테스트용 임시 키`와 앱을 닫으면 복원할 수 없다는 안내 | 없음 |

## 예외 케이스

| 조건 | 동작 | 근거 |
| --- | --- | --- |
| `KEY_MISSING` | 키를 되찾기 전에는 복원할 수 없고 앱이 저장소를 지우거나 새 키를 만들지 않는다는 안내 | `text-flow.test.tsx` `shows the cause and a retry…`, [시작 흐름](../flows/sidecar-lifecycle.md) |
| `KEYSET_AUTH_FAILED` | 이 키로 열 수 없고 저장소 파일을 바꾸지 않았다는 안내 | `app/src/lib/errors.ts`, 사이드카 `test_wrong_key_is_reported_and_store_is_left_unchanged` |
| `SIDECAR_START_FAILED` | `uv sync --project sidecar` 실행 여부 안내 | `app/src/lib/errors.ts` |

## 알려진 한계

- 키 백업, 저장소 이전, 키셋 목록·삭제가 없다.
- 실제 앱 창의 시각 확인은 자동화하지 못했다.

## 근거

- `app/src/features/text/text-flow.test.tsx` `sidecar failures`
