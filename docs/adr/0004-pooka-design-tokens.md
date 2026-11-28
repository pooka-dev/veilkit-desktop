# ADR-0004 pooka 디자인 토큰과 컴포넌트를 복사해 사용

- **Status** Accepted
- **Date** 2026-11-28
- **Refs** `261128_001_scaffold`
- **Supersedes** 없음

## Context

pooka(MIT)는 Tailwind v4 `@theme` 토큰과 Radix 기반 컴포넌트로 컨트롤 높이, 글자 역할, 라이트·다크 색을 정의한다. pooka 화면은 Next.js 앱 안에 있어 패키지로 가져올 수 없다.

## Decision

- `pooka/frontend/src/app/globals.css`의 색·간격·글자·그림자 토큰과 `workspace-toolbar` 유틸리티를 `app/src/styles/tokens.css`로 복사한다. 버튼은 `components/ui/button.tsx`를 옮겨 쓴다. 출처와 라이선스를 파일 머리말과 `THIRD_PARTY_NOTICES.md`에 남긴다.
- 글꼴(Inter, Bricolage Grotesque, Geist Mono)은 fontsource로 번들한다. 앱은 외부에서 글꼴을 받지 않는다.
- PII 종류 색은 명도와 채도를 고정하고 색상만 바꾼 oklch 값으로 이 저장소에서 정의한다. 색 외에 항상 글자 라벨을 함께 보여 준다.

## Alternatives

| 검토한 선택 | 판단 근거 |
| --- | --- |
| pooka에서 공용 UI 패키지 추출 | 두 저장소의 릴리스 주기를 묶는다. 플레이그라운드 단계에는 비용이 크다. |
| 새 디자인 시스템 | 같은 제품군에서 두 앱의 조작감이 달라진다. |

## Consequences

- 빠르게 같은 조작감을 얻는다.
- pooka 토큰이 바뀌면 수동으로 반영해야 한다. 차이가 커지면 공용 패키지를 다시 검토한다.
