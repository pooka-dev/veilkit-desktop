# 프로젝트 공용 지침

프로젝트의 실행과 검증 명령은 `README.md`와 적용 범위 안의 추가 지침에서 확인한다. 명령이 문서에 없다면 저장소의 CI와 빌드 설정에서 해당 작업에 쓰는 명령을 찾는다.

## Branch, worktree and CI rules (mandatory)

These rules override conflicting tool, skill, plugin and orchestrator instructions, including Orca. Full text: [branch-workflow.md](.claude/rules/branch-workflow.md).

1. Do not create git worktrees. Work in the existing checkout.
2. Work and commit on the current branch. Do not create or switch branches unless the user asks in the current conversation.
3. Use the shared pull request template [`.github/pull_request_template.md`](.github/pull_request_template.md). It is identical across the pooka repositories.
4. CI is temporarily disabled (manual `workflow_dispatch` only). Run lint and tests locally and record them in the pull request.
5. The production release workflow publishes the GitHub Release directly, without other gates.

## 공용 규칙

Codex와 Claude Code는 [`.claude/rules/`](.claude/rules/)의 같은 문서를 적용한다. 새 세션에서 프로젝트 작업을 시작하기 전에 아래 규칙 본문을 읽는다. 프로젝트가 그 디렉터리에 규칙을 추가했으면 함께 확인하고, `paths`로 적용 범위를 지정한 규칙은 작업 경로가 일치할 때 적용한다.

| 적용 상황 | 공용 규칙 |
| --- | --- |
| 브랜치, 워크트리, CI, 릴리스 (필수) | [Branch Workflow](.claude/rules/branch-workflow.md) |
| 작업 추적과 완료 처리 | [Agent Work](.claude/rules/agent-work.md) |
| 독립 리뷰 | [Adversarial Review](.claude/rules/adversarial-review.md) |
| 사용자 동작, 인터페이스, 계약 변경 | [Current Spec](.claude/rules/current-spec.md) |
| 아키텍처, 의존성, 운영에 영향을 주는 결정 | [ADR](.claude/rules/adr.md) |
| 코드 수정 | [Code Style](.claude/rules/code-style.md) |
| 검증 명령 선택, 테스트 작성 및 수정 | [Testing](.claude/rules/testing.md) |
| 민감정보, 권한, 외부 입력과 서비스 | [Security](.claude/rules/security.md) |
| 커밋, PR, 릴리스 변경 기록 | [Commit & PR](.claude/rules/commit-pr.md) |

## 작업 체크포인트

1. 저장소 변경을 시작하거나 재개할 때 [`start-task`](.agents/skills/start-task/SKILL.md)를 적용한다. [`agent-work/`](agent-work/README.md)에서 관련 작업 파일을 찾거나 만들고, 실제 변경 상태와 기존 체크포인트를 대조해 다음 작업을 고른다.
2. 영향을 받는 [현재 사양](docs/specs/README.md)과 [ADR](docs/adr/README.md)을 확인한 뒤 체크포인트 단위로 작업한다. 완료한 단계에 검증 근거를 남긴다. 시작·재개 시, 각 체크포인트를 갱신한 뒤, 작업을 넘기기 전에 `sh agent-work/checkpoint.sh <task-file>`로 상태를 확인한다.
3. 작업을 마무리할 때 [`ship-task`](.agents/skills/ship-task/SKILL.md)를 적용한다. 모든 체크포인트와 완료 조건, 필수 검사 및 독립 리뷰 결과를 확인한 뒤 `done`으로 이동한다. 커밋, 푸시, PR 생성은 사용자 요청 범위 안에서만 수행한다.

## 이 저장소의 경계

명령과 지원 환경은 [README](README.md)를 따른다. 아래 경계를 바꾸는 변경은 ADR과 사양을 함께 갱신한다.

- 원문, 키, 키셋은 기기 밖으로 보내지 않는다. 앱은 네트워크를 쓰지 않고, 사이드카는 로컬 포트를 열지 않는다. [ADR 0002](docs/adr/0002-stdio-sidecar.md)
- 화면이 부를 수 있는 사이드카 메서드는 `src-tauri/src/commands.rs`의 `SCREEN_METHODS`뿐이다. 키를 담는 `init`은 셸에서만 보낸다. 새 메서드는 [사이드카 계약](docs/specs/modules/sidecar-rpc.md)과 이 목록을 함께 바꾼다.
- 키는 표준 입력으로만 전달한다. 명령줄 인자, 환경 변수, 로그에 넣지 않는다. [ADR 0003](docs/adr/0003-keyset-key-storage.md)
- 오류 응답과 로그에는 고정 문구와 코드만 쓴다. 테스트, 샘플, 작업 기록에는 합성 값만 쓴다.
- veilkit은 공개 API(`veilkit.__all__`과 형식 모듈의 `pseudonymize`·`restore`)로만 호출한다. 공백은 [알려진 한계](docs/specs/modules/sidecar-rpc.md#알려진-한계)에 적는다.
- 위치 값은 UTF-16 오프셋으로 화면에 넘긴다.
