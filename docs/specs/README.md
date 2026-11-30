# 현재 사양

코드와 테스트에서 확인한 동작을 기록한다. 변경으로 영향을 받는 사양은 코드와 함께 최신 상태로 갱신한다. 동작의 이력은 Git과 [작업 기록](../../agent-work/README.md)에, 기술 결정은 [ADR](../adr/README.md)에 남긴다.

## 사양 추가

1. 대상에 맞는 양식을 복사한다. 프로젝트에 필요한 개체 종류나 경로가 정해져 있다면 그 규칙을 따른다.
2. frontmatter의 `code`에 저장소 루트 기준 코드 경로를, `updated`에 갱신 날짜를, `refs`에 관련 작업 ID를 적는다. 실제 사용자 또는 호출자가 관찰할 동작과 경계 조건을 적고 코드나 테스트를 근거로 연결한다.
3. 사양을 새로 만들면 아래 인덱스에 등록한다. 여러 사양에 공통인 계약은 `공통 규약`에서 관리한다.

| 개체 | 기본 경로 | 양식 |
| --- | --- | --- |
| 모듈, 서비스, 패키지, 명령 또는 컴포넌트 | `modules/<slug>.md` | [module.md](_templates/module.md) |
| 여러 개체를 거치는 동작 | `flows/<slug>.md` | [flow.md](_templates/flow.md) |
| 웹 페이지, 앱 화면 또는 데스크톱 화면 | `pages/<slug>.md` | [page.md](_templates/page.md) |

세부 기준은 [현재 사양 규칙](../../.claude/rules/current-spec.md)을 따른다.

## 인덱스

| 사양 | 범위 |
| --- | --- |
| [사이드카 JSON-RPC 계약](modules/sidecar-rpc.md) | 화면·셸·사이드카 사이의 메서드, 위치 단위, 오류 코드, 한도 |
| [사이드카 시작·재시작과 키셋 저장소 열기](flows/sidecar-lifecycle.md) | 프로필, 키체인 키, 사이드카 실행·재시작 |
| [텍스트 작업대](pages/text-workbench.md) | 텍스트 가리기·복원 화면 |
| [파일 작업대](pages/file-workbench.md) | 단일 파일 가리기·복원, 네이티브 선택과 저장 |
| [벌크 작업대와 manifest](flows/bulk-workbench.md) | 폴더와 여러 파일의 가리기·복원 |
| [PNG·PDF 가림 영역 검토](pages/media-review.md) | Vision OCR 후보, 수동 영역, 가림과 복원 |
| [AI용 문서 준비](pages/ai-payload.md) | PDF·이미지에서 가명화 텍스트와 검토한 JPEG 준비 |
| [설정](pages/settings.md) | 테마, 텍스트, XLSX·CSV 기본값, 저장소·엔진 진입 |
| [저장소 화면](pages/keyset-store.md) | 저장소·엔진 상태와 시작 실패 안내 |

## 공통 규약

- 화면에 보내는 오류는 `{code, message}`이다. 화면은 `code`로 한국어 안내를 고르고 `message`(고정 영문)는 표시하지 않는다. [오류 안내](../../app/src/lib/errors.ts)
- 오류, 로그, 검증 기록에는 입력 텍스트와 원문을 넣지 않는다. 테스트와 샘플은 합성 값만 쓴다.
- 위치는 UTF-16 코드 단위 오프셋이다.
