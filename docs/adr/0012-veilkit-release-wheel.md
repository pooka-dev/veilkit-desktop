# ADR-0012 Desktop의 VeilKit 엔진을 릴리스 휠로 고정

- **Status** Accepted
- **Date** 2026-12-01
- **Refs** `261201_006_veilkit-release-pin`

## Context

형제 체크아웃으로 VeilKit을 설치하면 개발자마다 다른 커밋을 빌드하고 같은 엔진 버전을 표시할 수 있다. Desktop 개발 환경과 설치본에 같은 검증된 릴리스가 필요하다. 격리 CPython을 동봉하는 방식은 ADR 0005를 따른다.

## Decision

`sidecar/pyproject.toml`의 버전과 GitHub 릴리스 휠 URL을 고정하고 `sidecar/uv.lock`에 기록한다. 개발 환경은 `uv sync --locked`를 사용한다. 설치본 빌드는 같은 잠금 파일에서 해시가 있는 요구 사항을 내보내 빈 번들에 설치한다. Apple Silicon macOS의 `files`에는 같은 릴리스의 네이티브 포맷 휠이 들어간다. Windows는 `media`를 선택한다.

## Alternatives

| 선택 | 판단 근거 |
| --- | --- |
| 형제 체크아웃을 편집 가능하게 설치 | 빌드 입력이 현재 작업 디렉터리 상태에 따라 바뀐다. |
| 릴리스 태그에서 소스를 받아 빌드 | 버전은 고정할 수 있지만 각 Desktop 빌드가 Python과 Rust 휠을 다시 빌드한다. |

## Consequences

엔진 버전을 올릴 때 코어와 네이티브 포맷 휠의 버전·URL을 함께 바꾸고 잠금 파일을 갱신한다. 첫 다운로드에는 릴리스 자산에 접근할 수 있어야 한다. 실행 시 사이드카는 번들에 설치된 엔진을 사용한다. [사이드카 사양](../specs/modules/sidecar-rpc.md)
