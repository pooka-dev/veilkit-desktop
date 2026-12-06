---
id: "261204_005_oss-license-readiness"
date: "2026-12-04"
task: "pooka 저장소 4곳을 OSS로 공개할 수 있게 라이선스 정리"
epic: "misc"
status: progress
related-code: [native/windows-ocr/Cargo.toml, ../veilkit-oss/packages/veilkit/pyproject.toml, ../veilkit-oss/packages/veilkit/THIRD_PARTY_NOTICES.txt, ../veilkit-oss/scripts/check_core_distribution.py, ../veilkit-oss/THIRD_PARTY_NOTICES.md, ../veilkit-oss/CHANGELOG.md, ../veilkit-oss/integrations/claude-code/.claude-plugin/plugin.json, ../pooka/LICENSE, ../pooka/backend/pipeline/LICENSE, ../pooka/THIRD_PARTY_NOTICES.md, ../pooka/frontend/package.json, ../pooka/backend/kordoc/package.json, ../pooka/backend/evals/browser_shim/package.json, ../pooka/backend/pyproject.toml, ../pooka/backend/app/main.py, ../pooka/backend/pipeline/privacy/VEILKIT-LICENSE.txt, ../pooka/backend/pipeline/file_pseudonyms/VEILKIT-LICENSE.txt, ../pooka-landing/THIRD_PARTY_NOTICES.md]
spec: pending
adr: pending
review: "passed (2026-12-04, rounds 2)"
links: [agent-work/misc/pending/261204_003_release-license-notices.md, ../pooka-landing/agent-work/misc/pending/261204_001_oss-license-readiness.md]
---

# pooka 저장소 4곳을 OSS로 공개할 수 있게 라이선스 정리

## 목표

2026-12-04 담당자 요청: "모두 OSS로 전환가능한 수준으로 라이센스 관리해줘". 대상은 pooka, pooka-landing, veilkit-oss, veilkit-desktop이다. 각 저장소의 라이선스 선언과 메타데이터를 실제 내용과 맞추고, 저장소에 든 제3자 코드·자료의 고지를 갖춘다. 담당자가 정할 사항은 근거와 함께 정리한다. pooka와 veilkit-oss에는 로컬 작업 기록이 없어서 이 파일에 네 저장소를 함께 기록한다. pooka-landing은 자체 작업 파일을 둔다.

## 범위

- 포함: 루트 LICENSE, 매니페스트의 license 필드, 배포물 메타데이터, 저장소 안 제3자 코드·자료의 고지, 출처가 불분명한 자료 목록
- 제외(별도 작업): 설치본에 모든 의존성의 고지를 모으는 일(`261204_003`, pooka 프런트엔드 번들 포함), git 이력 재작성, 상표 사용 판단, 내부 문서 삭제

## Acceptance

- [ ] 네 저장소의 루트 LICENSE와 매니페스트 license 필드가 서로 맞는다. pooka-landing은 담당자가 라이선스를 정한 뒤 반영한다.
- [ ] 저장소에 소스째 들어 있는 제3자 코드·자료마다 출처와 라이선스 고지가 있다.
- [ ] 배포물 메타데이터가 실제 라이선스를 반영한다(veilkit 휠의 데이터 라이선스).
- [ ] 담당자 결정이 필요한 항목이 근거와 함께 정리되어 있다.

## 체크포인트

- [x] CP-01 네 저장소의 라이선스 상태를 읽기 전용으로 점검한다
  - 근거: 2026-12-04 저장소별 읽기 전용 점검 3건(pooka, pooka-landing, veilkit-oss)과 직접 점검(veilkit-desktop). 주요 주장은 직접 다시 확인했다: landing은 LICENSE 없음과 `package.json` 9개에 license 없음, veilkit-oss는 휠 `License-Expression: MIT`인데 `en_financial.tsv`에 apra 116행·osfi 74행이 있음과 `plans/` 강제 추적, pooka는 LICENSE 끝 안내 문장·템플릿 자리표시자·react-icons의 Font Awesome 6 사용. desktop은 비밀값 패턴 없음, 추적 파일의 이메일은 업스트림 라이선스 원문뿐, 아이콘은 단순 도형 SVG.
- [x] CP-02 veilkit-desktop: `native/windows-ocr/Cargo.toml`에 `license = "MIT"`를 넣는다
  - 근거: `cargo metadata --locked --no-deps --manifest-path native/windows-ocr/Cargo.toml`가 `windows-ocr MIT`를 보고, `Cargo.lock` 변경 없음.
- [x] CP-03 veilkit-oss: 휠의 라이선스 식을 데이터까지 반영하고 데이터 고지를 휠에 넣는다
  - 근거: `packages/veilkit/pyproject.toml`을 `MIT AND CC-BY-4.0 AND OGL-Canada-2.0`과 `license-files = ["LICENSE", "THIRD_PARTY_NOTICES.txt"]`로 바꿈. `uv build --package veilkit` 결과 휠에 `licenses/THIRD_PARTY_NOTICES.txt`와 `License-Expression: MIT AND CC-BY-4.0 AND OGL-Canada-2.0`, sdist에 `THIRD_PARTY_NOTICES.txt`. `scripts/check_core_distribution.py`의 `check_core_metadata`가 새 휠은 통과시키고, 고지 파일이 빠지거나 식이 `MIT`이거나 없는 휠은 거부. `git diff --check` 통과, `python -m unittest discover -s packages/veilkit/tests -p test_text_core.py` 29개 OK(1 skipped). `THIRD_PARTY_NOTICES.md`에 KFTC·CREFIA 항목, `CHANGELOG.md` Unreleased, 플러그인 `plugin.json`에 `"license": "MIT"`.
- [x] CP-04 pooka: 표준 MIT 형식, 매니페스트 license, 템플릿 자리표시자, 저장소 안 제3자 UI·아이콘 고지
  - 근거: `LICENSE`와 사본 `backend/pipeline/LICENSE`를 저작권 두 줄과 MIT 본문만 남긴 형식으로 정리(Vstorm 행은 `Copyright (c) 2025 Vstorm (full-stack-ai-agent-template)`, THIRD_PARTY_NOTICES 안내는 README에 이미 있음). `frontend`·`backend/kordoc`·`backend/evals/browser_shim`의 `package.json`과 lockfile 루트 항목에 `"license": "MIT"`, `npm ls --depth=0`(frontend) 통과. `backend/pyproject.toml` authors를 `pooka contributors`로, `backend/app/main.py`의 OpenAPI `contact` 자리표시자 삭제, `uv lock --check` 통과, `pytest tests/api/test_openapi.py` 6 passed. `THIRD_PARTY_NOTICES.md`에 8starlabs UI·Kibo UI(MIT)와 Font Awesome Free 6(CC BY 4.0)·Simple Icons(CC0) 항목. 1차 리뷰 뒤 `frontend/src/components/ui/`의 shadcn/ui 항목(Copyright (c) 2023 shadcn, MIT 전문)을 더하고, `backend/pipeline/{privacy,file_pseudonyms}/VEILKIT-LICENSE.txt`를 veilkit-oss `LICENSE`와 같게 맞췄다(`diff` 결과 차이 없음). `node --test desktop/bundled-skills.test.cjs` 7개, `.github/scripts/publish-desktop-release.test.mjs` 3개 통과. 진행 중인 아이콘 작업이 고친 `desktop/package.json`은 건드리지 않았다(재개 메모).
- [x] CP-05 pooka-landing: Pretendard 고지를 두고 담당자 결정 항목을 작업으로 등록한다
  - 근거: `THIRD_PARTY_NOTICES.md`(Pretendard 1.3.9 저작권과 OFL-1.1 전문, `pretendard/dist/LICENSE.txt`와 같은 내용), `agent-work/misc/pending/261204_001_oss-license-readiness.md`. 1차 리뷰 뒤 두 파일을 저장소 prettier 설정(pooka 프런트엔드의 prettier 3.10.1, `--no-config`에 `singleQuote`·`printWidth 80`·`trailingComma all`)으로 정리하고 `--check` 통과. landing 빌드는 node_modules가 없어 실행하지 않았다.
- [x] CP-06 veilkit-desktop 설치본: veilkit 어휘 데이터의 출처 표기, 글꼴 OFL 전문, pooka MIT 고지를 `261204_003` 범위에 더한다
  - 근거: `app/dist/assets`에 woff2 16개가 있고 `grep -ri "Open Font License" app/dist` 결과 없음. 설치본 리소스는 `tauri.windows.conf.json`의 `.sidecar-bundle/`뿐이라 저장소 `THIRD_PARTY_NOTICES.md`가 들어가지 않는다. 세 항목을 `agent-work/misc/pending/261204_003_release-license-notices.md`의 범위에 추가.
- [ ] CP-07 담당자 결정 항목을 정리해 답을 받는다
- [x] CP-08 저장소별 변경을 독립 리뷰한다
  - 근거: 2026-12-04 독립 리뷰 2회. 1차 major 1·minor 5(수용 5, 이월 1), 2차 minor 2(모두 수용). 출고를 막는 항목은 없다. 처리 내용은 `## 예외 케이스`에 기록.

## 예외 케이스

- **1차 리뷰(2026-12-04) major 1건, minor 5건: 수용 5건, 이월 1건.**
  - (major) pooka `frontend/src/components/ui/`의 shadcn/ui 유래 코드에 고지가 없음: 수용. Radix 래퍼 구조와 class 문자열이 shadcn/ui와 같고 템플릿 기준선(`f41da46`)에서 들어왔다. `THIRD_PARTY_NOTICES.md`에 저작권 표시와 MIT 전문을 넣었다. 저작권 표시는 shadcn-ui/ui `LICENSE.md`의 "Copyright (c) 2023 shadcn"이다. 다른 템플릿 유래 파일의 업스트림은 감사하지 않았다.
  - (minor) pooka `desktop/package.json`에 `license`가 없음: 이월. 이 파일에는 커밋하지 않은 아이콘 작업이 있어 섞지 않는다. 아이콘 작업을 커밋한 뒤 `"license": "MIT"`와 `desktop/package-lock.json` 루트 항목을 고친다. 재개 메모에 남겼다.
  - (minor) pooka `VEILKIT-LICENSE.txt` 두 사본에 veilkit-oss 원문에 없는 Vstorm 행이 있음: 수용. privacy 사본은 `8371129`에서 veilkit-oss의 첫 `LICENSE`(`b12f865`)에 pooka `LICENSE`의 Vstorm 행을 더한 형태로 만들어졌고, file_pseudonyms 사본은 `8be686c`에서 그 사본을 복사했다. veilkit-oss `LICENSE`와 같게 맞췄다(`cmp` 결과 같음). 템플릿 기준선 `f41da46`에는 `backend/pipeline/`이 없고, `git log --follow`로 추적한 `document.py`와 `rules.py`의 이전 위치(`app/services/protected_runtime/privacy.py`, `app/services/pii/rules.py`)도 기준선 이후에 생겼다.
  - (minor) veilkit `THIRD_PARTY_NOTICES.txt`가 `SOURCES.json`이 모든 출처의 조건과 SHA-256을 기록한다고 씀: 수용. KFTC·CREFIA 항목에는 URL·확인일·범위만 있다. 라이선스가 있는 스냅샷(FDIC, NCUA, OSFI, APRA)과 한국 목록을 나눠 적었다.
  - (minor) react-leaflet을 "미사용 의존성"이라고 적음: 수용. `map-leaflet.tsx`가 import하지만, 이를 부르는 `map-message.tsx`의 `MapMessage`를 쓰는 곳이 없어 번들에 들어가지 않는다. 재개 메모를 고쳤다.
  - (minor) landing의 새 파일 두 개가 `prettier --check`에 걸림: 수용. OFL 원문 29행 끝 공백과 front matter 배열 줄바꿈을 prettier로 고쳤다.
- **2차 리뷰(2026-12-04) minor 2건: 모두 수용해 고쳤다.** 1차 지적 6건은 해소(5건)되거나 이월이 기록(1건)되었다고 확인했다.
  - shadcn/ui 문단이 accordion을 예로 들면서 모두 pooka가 고쳤다고 씀: accordion, alert, avatar 등 12개는 기준선 이후 바뀌지 않았다(`git diff --numstat f41da46`). dialog와 select처럼 일부만 고쳤다고 바로잡았다.
  - VEILKIT-LICENSE의 유래와 근거 커밋이 틀림: 위 항목의 유래와 근거를 확인한 커밋으로 바로잡았다. 결론(템플릿 유래 코드 없음)은 리뷰어가 맞다고 확인했다.
- **2차 리뷰 확인 필요 항목**
  - pooka 작업 트리에 이 작업과 관계없는 미커밋 변경이 있다: 아이콘 작업과 `frontend/src/components/chat/chat-container.tsx`·`chat-detail-panel.tsx`·`chat-detail-panel.test.tsx`, `workbench/document-dialog.tsx`. 라이선스 변경을 커밋할 때 이 파일들을 빼야 한다.
  - pooka `backend/pipeline/LICENSE`(`pooka-pipeline-workbook`)에도 Vstorm 행이 있다. 이 파일은 루트 `LICENSE`의 사본이라는 설명대로 루트와 같게 둔다. 과한 표기일 뿐 해롭지 않다.
  - `backend/alembic/env.py`와 `script.py.mako`는 Alembic(MIT)이 생성한 뼈대다. 관례상 고지하지 않는다.
- **1차 리뷰 확인 필요 항목**
  - APRA 출처 표시 문구: https://www.apra.gov.au/copyright 를 확인했다. 웹사이트 자료 전체에 CC BY 4.0을 적용하고(Commonwealth Coat of Arms, APRA 로고, 제3자 자료 제외), 출처 표시를 "© Australian Prudential Regulation Authority 2024"로 요청한다. 고지 문구와 같다. ADI 목록을 따로 지목하지는 않는다.
  - veilkit 릴리스 전체 경로(`check_core_distribution.py` 전체, `twine check --strict`)는 네트워크가 필요해 실행하지 않았다. 릴리스 때 확인한다.
  - veilkit-desktop이 새 veilkit으로 올릴 때의 감사 갱신과 허용 목록 범위: `261204_003`에 적었다.
  - pooka가 `_lexicons`가 든 veilkit으로 올릴 때 `THIRD_PARTY_NOTICES.md`의 "ships the wheel with its Python metadata and MIT license" 문장을 고친다. 지금 pooka가 쓰는 0.1.1(`806320c`)에는 `_lexicons`가 없다. 재개 메모에 남겼다.
  - landing 빌드 결과물에 Pretendard woff2와 고지가 함께 들어가는지: landing 작업 파일의 체크리스트에 있다.

## 재개 메모

CP-08까지 마쳤다. CP-07 담당자 결정을 기다린다. 결정을 기다리는 항목:

- pooka-landing의 라이선스(형제 저장소와 같은 MIT 제안), 저작권자 표기, 브랜드 자산(POOKA 이름, 마스코트) 제외 여부
- 저작권자 표기 통일: veilkit-oss `pooka-dev`+`pooka contributors`, pooka `pooka contributors`, desktop `Veilkit Desktop contributors`. 법인이나 실명으로 바꿀지
- 출처 기록이 없는 자료: (결정 2026-12-04: pooka `frontend/public/landing/workspace-still-life.webp`는 삭제. 랜딩 첫 화면 그림을 빼고 공유 이미지는 `/opengraph-image`로 바꿨다) landing의 검토 시안 HTML·JPG, Gemini·ImageGen 생성 이미지 17장과 `concept.md`
- 공개 범위에서 뺄 내부 자료: veilkit-oss `plans/veilkit-next/*.ko.md` 3개(.gitignore에 있으나 강제 추적), benchmarks 문서의 Pooka 내부 경로, landing 작업 기록의 비공개 저장소 경로. pooka는 이미 public이고 이력에 `plans/`·`agent-work/`가 남아 있다.
- pooka의 react-leaflet·@react-leaflet/core(Hippocratic-2.1, OSI 비승인). `frontend/src/components/chat/map-leaflet.tsx`가 import하지만, 이를 동적으로 부르는 `map-message.tsx`의 `MapMessage`를 쓰는 곳이 없어 번들(`.next/static`)에는 없다. 결정 2026-12-04: 제거. `leaflet`·`react-leaflet`·`@types/leaflet`, 두 파일과 `MapSpec`·`MapMarker` 타입을 지웠다.
- pooka 설치본 고지: 프런트엔드 번들의 npm 의존성 전문, a2ui·antlr4 라이선스 원문, caniuse-lite(CC-BY-4.0). pooka 쪽 작업으로 등록할지
- MPL-2.0 허용(veilkit-desktop의 option-ext)

후속 작업(담당자 결정과 무관):

- [x] pooka `desktop/package.json`과 `desktop/package-lock.json` 루트 항목에 `"license": "MIT"`. 2026-12-04 아이콘 작업이 develop에 들어간 뒤 반영했다. 근거: pooka `desktop`에서 `npm test` 통과(node 40, 하네스 22).
- pooka가 `_lexicons`가 든 veilkit으로 올릴 때 `THIRD_PARTY_NOTICES.md`의 veilkit 휠 라이선스 문장을 `MIT AND CC-BY-4.0 AND OGL-Canada-2.0`과 데이터 고지에 맞춘다.
