---
id: "261204_004_drop-ensurepip-vcpkg-metrics"
date: "2026-12-04"
task: "Python 번들에서 ensurepip(pip·certifi) 제외와 vcpkg 메트릭 끄기"
epic: "misc"
status: done
completed-at: "2026-12-04"
related-code: [scripts/stage-sidecar.mjs, scripts/license-audit.mjs, scripts/license-audit.test.mjs, scripts/stage-tesseract.mjs, scripts/stage-tesseract.test.mjs, third_party/sidecar-python/packages.json, THIRD_PARTY_NOTICES.md, README.md]
spec: "none: 앱 화면과 사이드카 계약 변경 없음, 번들 구성과 빌드 동작은 README와 THIRD_PARTY_NOTICES.md에 기록"
adr: "docs/adr/0014-source-built-tesseract.md, docs/adr/0015-dependency-license-gate.md (기존 결정 갱신, 새 ADR 없음)"
review: "passed (2026-12-04, rounds 2)"
links: [agent-work/misc/done/261204_001_dependency-license-gate.md, agent-work/misc/done/261203_003_tesseract-gpl-source.md, agent-work/misc/pending/261204_003_release-license-notices.md, agent-work/misc/progress/261204_002_macos-lxml-libiconv.md, docs/adr/0014-source-built-tesseract.md, docs/adr/0015-dependency-license-gate.md]
---

# Python 번들에서 ensurepip(pip·certifi) 제외와 vcpkg 메트릭 끄기

## 목표

2026-12-04 담당자 요청 두 가지를 반영한다.

- "certifi는 제거 해줘 관련 부분도 제거": certifi(MPL-2.0)는 CPython의 `ensurepip`이 담은 pip 휠(`ensurepip/_bundled/pip-25.0.1-py3-none-any.whl`)에 vendored되어 설치본에 들어간다. 사이드카는 pip를 쓰지 않으므로 `ensurepip`째 뺀다.
- vcpkg 메트릭: 빌드 PC 설정과 관계없이 vcpkg가 사용 데이터를 보내지 않게 한다.

## 범위

- `scripts/stage-sidecar.mjs`: Windows·macOS 런타임을 복사할 때 표준 라이브러리의 `ensurepip`을 뺀다. 동봉할 Python 폴더 안에 휠 파일이 남아 있으면 빌드를 멈춘다.
- `third_party/sidecar-python/packages.json`: 두 플랫폼 런타임 목록에서 pip 항목과 certifi 설명을 뺀다.
- `scripts/stage-tesseract.mjs`: vcpkg를 `VCPKG_DISABLE_METRICS=1`로 실행하고, 처음 받을 때는 `bootstrap.ps1 -disableMetrics`로 준비한다.
- 문서: ADR 0014·0015, `THIRD_PARTY_NOTICES.md`, README, `261204_003`의 certifi·메트릭 서술
- macOS lxml은 `261204_002`에서 다룬다.

## Acceptance

- [x] Windows 설치본의 `sidecar\python`에 `ensurepip`, pip, certifi가 없고, 동봉할 Python 폴더에 휠 파일이 있으면 빌드가 멈춘다.
- [x] 감사 목록과 문서에서 pip·certifi 항목이 빠지고, MPL-2.0 의존성 서술이 현재 구성과 맞는다.
- [x] vcpkg는 빌드 PC의 환경 변수와 관계없이 메트릭을 끈 상태로 실행된다.
- [x] 스크립트 테스트와 Windows 전체 빌드가 통과한다.

## 체크포인트

- [x] CP-01 `ensurepip`을 빼고 번들 안의 휠을 검사한다
  - 근거: `stage-sidecar.mjs`가 Windows는 `Lib/ensurepip`, macOS는 `lib/python3.12/ensurepip`을 `site-packages`와 함께 복사에서 빼고, `license-audit.mjs`의 `bundledWheels`가 찾은 `.whl`을 `assertNoGpl`의 문제로 넘긴다. `node --test scripts/*.test.mjs` 29/29 통과("bundledWheels finds wheel files at any depth of the bundled Python" 포함).
- [x] CP-02 vcpkg 메트릭을 끈다
  - 근거: `stage-tesseract.mjs`의 `vcpkgEnvironment`가 빌드 PC의 `VCPKG_*`·`X_VCPKG_*`를 지우고 `VCPKG_DISABLE_METRICS=1`을 넣으며, `bootstrap.ps1`에 `-disableMetrics`, `vcpkg install`에 `--disable-metrics`를 준다. 테스트 "runs vcpkg without the build PC's vcpkg settings and with metrics off"가 대소문자를 바꾼 `vcpkg_disable_metrics=0`도 지우고 1로 두는 것을 확인. 두 인자는 테스트하지 않는다(`buildTesseract`에는 단위 테스트가 없다).
- [x] CP-03 감사 목록과 문서를 갱신한다
  - 근거: `packages.json` 두 런타임에서 pip 항목을 빼고 런타임 설명에 ensurepip 제외를 적음. ADR 0014(메트릭 상시 끔), ADR 0015(certifi 제외, 번들 안 휠 검사, MPL-2.0은 option-ext만), README(ensurepip 제외와 vcpkg 메트릭), `THIRD_PARTY_NOTICES.md`(MPL-2.0 문단), `261204_003`(MPL 항목) 갱신. `grep -i certifi`로 남은 서술이 제외 사실뿐임을 확인.
- [x] CP-04 Windows 전체 빌드로 확인한다
  - 근거: 2차 리뷰 뒤 마지막 코드 수정(`scripts/lxml-macos.mjs` 02:12) 이후인 2026-12-04 02:13~02:15에 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-windows.ps1`을 다시 실행해 종료 코드 0. 로그에 "npm packages and Rust crates carry only audited licenses", "The Python runtime and packages match the license audit", vcpkg "All requested installations completed successfully". 설치본 `Veilkit_0.1.0_x64-setup.exe` 27.68 MiB(29,027,521바이트) SHA256 B75370EAB97F2CFAE1247175ABFD80966389A380A5D4A6AEDB8959E4FA84E81A. 동봉 폴더 `src-tauri/.sidecar-bundle/python`에서 `ensurepip`, `.whl`, pip, certifi를 `find`로 찾지 못함. 기존 vcpkg 도구와 설치된 포트를 재사용해 `bootstrap.ps1 -disableMetrics`는 실행되지 않았다. 첫 빌드(설치본 SHA256 A5201C9B…D5DE)는 2차 리뷰 수정 전 코드였다.

## 최종 사양

- Windows·macOS 빌드는 python-build-standalone 런타임을 복사할 때 `site-packages`와 함께 표준 라이브러리의 `ensurepip`을 뺀다. 설치본에 pip와 pip가 vendored한 certifi(MPL-2.0)가 들어가지 않는다. 사이드카는 pip를 쓰지 않는다.
- 동봉할 Python 폴더 어디에든 `.whl` 파일이 있으면 `assertNoGpl`이 그 경로를 문제로 출력하고 빌드를 멈춘다. 휠 안의 vendored 코드는 설치된 배포판 검사로 보이지 않기 때문이다.
- `packages.json`의 두 런타임 목록에 pip가 없고, 런타임 설명에 ensurepip 제외를 적는다.
- vcpkg는 항상 메트릭을 끈 채 실행된다. 빌드 PC의 `VCPKG_*`·`X_VCPKG_*` 환경 변수를 대소문자와 관계없이 지우고 `VCPKG_DISABLE_METRICS=1`을 넣는다. 처음 받을 때 `bootstrap.ps1 -disableMetrics`, 설치 때 `vcpkg install --disable-metrics`를 준다.
- 앱 화면과 사이드카 계약은 바뀌지 않는다.

## 예외 케이스

- **1차 리뷰(2026-12-04) minor 3건: 모두 수용해 고쳤다.**
  - 이전 시험판 위에 다시 설치할 때 남는 파일 목록에 `sidecar\python\Lib\ensurepip`(certifi를 담은 pip 휠)이 빠짐: NSIS 설치 프로그램은 같은 버전을 다시 설치할 때 이전 파일을 지우지 않는다. `261204_003`의 남는 파일 목록과 Acceptance에 넣었다.
  - CP-04 근거의 명령 문자열이 깨짐: `scripts\build-windows.ps1`의 `\b`가 백스페이스 문자로 들어가 있었다. 바로잡았다.
  - `261203_003` 완료 기록의 최종 사양이 지금과 다름: 두 곳의 vcpkg 메트릭 서술에 이 작업 이후 항상 끈다는 설명을 더했다.
- **1차 리뷰 확인 필요 항목**
  - macOS 런타임의 다른 `.whl`: Windows 런타임에는 `Lib/test`가 없어 ensurepip의 휠만 있었다. macOS python-build-standalone에 `test/wheeldata` 같은 휠이 있으면 새 검사에서 멈춘다. `261204_002`의 Mac 첫 빌드 확인 목록에 넣었다.
  - 처음 받는 vcpkg 경로: 아래 2차 리뷰 첫 항목을 본다.
- **2차 리뷰(2026-12-04) minor 4건: 모두 수용해 고쳤다.** 1차 수정 3건은 반영되었다고 확인했다.
  - 처음 받는 vcpkg 경로를 "단위 테스트가 인자를 확인한다"고 씀: 사실과 다르다. 단위 테스트는 환경 변수만 확인하고, `-disableMetrics`·`--disable-metrics` 인자는 테스트하지 않으며 이 경로는 실행된 적이 없다. Acceptance 3은 두 호출이 모두 `VCPKG_DISABLE_METRICS=1` 환경으로 실행되어 충족된다. CP-02 근거와 이 절을 고쳤다. 깨끗한 PC 빌드에서 로그와 vcpkg 루트의 `vcpkg.disable-metrics` 파일로 확인한다.
  - Windows 빌드 근거가 최종 코드보다 이름: 첫 빌드 뒤 `lxml-macos.mjs`와 `stage-sidecar.mjs`가 바뀌었다. 2차 리뷰 수정까지 마친 코드로 다시 빌드하고 CP-04 근거를 바꿨다.
  - `261204_001`의 `links`가 없는 경로(`pending/261204_002…`)를 가리킴: `progress/`로 고쳤다.
  - `261204_001`의 후속 설명이 현재 상태와 다름: 소스 빌드가 진행 중(Mac 미확인)이고, 지금 코드에서는 macOS 빌드가 Python 검사 전의 lxml SDK 버전 검사에서 멈춘다고 고쳤다. 완료 당시의 기대("GNU libiconv … 한 건으로 멈춰야 한다")에는 지금은 해당하지 않는다고 덧붙였다.

## 결정

새 ADR은 없다. [ADR 0014](../../../docs/adr/0014-source-built-tesseract.md)에 vcpkg 메트릭을 항상 끈다는 운영 방식을, [ADR 0015](../../../docs/adr/0015-dependency-license-gate.md)에 ensurepip 제외, 번들 안 휠 검사, MPL-2.0 의존성이 option-ext만 남았다는 점을 더했다. 앱 화면과 사이드카 계약이 바뀌지 않아 현재 사양은 갱신하지 않았다.

## 검증

- `node --test scripts/*.test.mjs`: 30개 통과(`261204_002`의 lxml 테스트 포함, 건너뜀 0)
- `npm test`: 화면 테스트 34개와 스크립트 테스트 30개 통과
- `npm run check`: 통과
- `git diff --check`(README, docs, scripts): 통과
- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-windows.ps1`: 최종 코드로 종료 코드 0, 설치본 SHA256 B75370EA…E81A(CP-04)
- 독립 리뷰 2회: 1차 minor 3건, 2차 minor 4건, 모두 수용
- 확인하지 못한 항목
  - macOS 빌드에서 `lib/python3.12/ensurepip` 제외와 휠 검사(`261204_002`)
  - `bootstrap.ps1 -disableMetrics`로 vcpkg를 처음 받는 경로. 새 `src-tauri/target/tesseract-windows`에서 빌드해 로그와 `vcpkg.disable-metrics` 파일을 본다.

## 재개 메모

완료. 커밋은 담당자 승인을 기다린다. macOS 확인은 `261204_002`, 설치본 고지와 같은 버전 재설치 문제는 `261204_003`에서 다룬다.
