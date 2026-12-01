---
id: "261201_006_veilkit-release-pin"
date: "2026-12-01"
task: "Desktop VeilKit 정식 릴리스 고정"
epic: "misc"
status: done
completed-at: "2026-12-01"
related-code: ["sidecar/pyproject.toml", "sidecar/uv.lock", "scripts/stage-sidecar.mjs"]
spec: ["docs/specs/modules/sidecar-rpc.md", "docs/specs/flows/sidecar-lifecycle.md"]
adr: 0012
review: "passed (2026-12-01, rounds 2)"
links: ["https://github.com/pooka-dev/veilkit-oss/releases/tag/v0.2.0"]
---

# Desktop VeilKit 정식 릴리스 고정

## 목표

Desktop 개발 환경과 번들이 같은 공개 VeilKit 0.2.0 엔진을 설치하게 한다.

## 범위

코어와 Apple Silicon macOS 네이티브 포맷 휠, 의존 잠금, 로컬 빌드와 원격 Desktop main을 확인한다.

## Acceptance

- [x] 개발과 설치본이 같은 VeilKit 릴리스와 필요 포맷 휠을 해시로 고정한다.
- [x] 로컬 검증과 설치본 사이드카 왕복에서 0.2.0을 확인한다.
- [x] 독립 검토를 거쳐 Desktop 기본 브랜치에 반영한다.

## 체크포인트

- [x] CP-01 Desktop 기본 브랜치와 현재 패키징 경로를 확인한다.
  - 근거: Desktop 기본 브랜치 `main`을 `692a11e`로 fast-forward했고 병합된 체크아웃 브랜치를 정리했다. 개발과 번들의 형제 체크아웃 참조를 확인했다.
- [x] CP-02 릴리스 휠 잠금과 개발·번들 검증.
  - 근거: 코어·macOS 네이티브 포맷 휠의 `uv.lock` 해시가 v0.2.0의 `SHA256SUMS`와 일치했다. `npm run build`로 `.app`과 `.dmg`를 생성했다. 번들 JSON-RPC가 0.2.0과 파일 형식 7개를 보고했고 070·대표번호·이메일 세 구간을 가린 뒤 재시작한 사이드카에서 복원했다. macOS 코드 서명 검증과 DMG 체크섬 검증을 통과했다.
- [x] CP-03 사양·ADR·독립 검토와 기본 브랜치 반영 준비.
  - 근거: ADR 0012와 의존·라이프사이클 사양을 갱신했다. 독립 검토가 공개 자산 해시, 잠금 내보내기, 새 개발 환경과 실제 번들을 검증했다. `git diff --check` 통과.

## 최종 사양

개발과 패키징에서 VeilKit 0.2.0 코어 릴리스 휠을 사용한다. macOS Apple Silicon의 `files`는 같은 릴리스 네이티브 포맷 휠도 설치한다.

## 예외 케이스

Windows `media`의 Windows x64 해시 기반 의존성 해석을 확인했다. NSIS 빌드와 실제 Windows 실행 확인은 수동 검증 항목에 남아 있다. macOS 설치본은 로컬 검증용 임시 서명을 사용한다.

## 결정

번들 경로에 외부 휠을 설치하는 방법과 범위는 ADR 0012에 기록했다.

## 검증

`uv lock --check`, 사이드카 테스트 56개, 화면 타입 검사와 테스트 33개, Ruff 검사·포맷, Cargo 포맷·Clippy·테스트 22개를 통과했다. 잠금 해제가 필요한 키체인 테스트 1개는 기본 실행에서 건너뛰었다. 로컬 빌드와 번들 사이드카 왕복을 확인했다.
