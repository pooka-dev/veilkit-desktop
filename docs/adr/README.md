# 아키텍처 결정 기록

의존성, 데이터 모델, 공개 계약, 운영 방식처럼 이후 작업의 선택에 영향을 주는 결정을 기록한다. 결정 하나에 파일 하나를 사용하고 검토한 대안과 각 선택의 영향을 적는다.

1. 다음 번호를 확인하고 [ADR 양식](_template.md)을 `NNNN-<slug>.md`로 복사한다.
2. 배경, 채택한 선택, 대안과 실제 영향을 적고 관련 작업 ID를 `Refs`에 기록한다. 결정이 확정되면 `Accepted`로 갱신한다.
3. 아래 인덱스에 등록한다. 제안은 `Proposed`, 채택한 결정은 `Accepted`로 표시한다. 결정을 바꿀 때에는 새 ADR과 이전 ADR을 연결하고 이전 ADR을 `Superseded`로 갱신한다.

세부 기준은 [ADR 규칙](../../.claude/rules/adr.md)을 따른다.

## 인덱스

| 번호 | 결정 | 상태 |
| --- | --- | --- |
| [0001](0001-desktop-shell.md) | Tauri 2 셸과 macOS Apple Silicon 우선 지원 | Accepted |
| [0002](0002-stdio-sidecar.md) | 표준 입출력 JSON-RPC 사이드카와 셸 중계 | Accepted |
| [0003](0003-keyset-key-storage.md) | 키셋 키를 macOS 키체인에 보관 | Accepted |
| [0004](0004-pooka-design-tokens.md) | pooka 디자인 토큰과 컴포넌트를 복사해 사용 | Accepted |
| [0005](0005-bundled-python.md) | Apple Silicon 설치본에 격리된 CPython 동봉 | Accepted |
| [0006](0006-native-file-selection.md) | 네이티브 파일 선택과 저장 권한 | Accepted |
| [0007](0007-bulk-manifest.md) | Rust 벌크 큐와 버전이 있는 manifest | Superseded by 0008 |
| [0008](0008-authenticated-bulk-manifest.md) | 키셋 저장소에 연결된 벌크 manifest 인증 | Accepted |
| [0009](0009-local-app-preferences.md) | 작업 기본값의 로컬 저장 | Accepted |
| [0010](0010-native-vision-ocr.md) | macOS Vision OCR와 앱의 가림 경계 | Accepted |
| [0011](0011-local-ai-file-payload.md) | 텍스트 우선 AI 문서 준비와 Windows 시험 배포 | Accepted |
| [0012](0012-veilkit-release-wheel.md) | Desktop의 VeilKit 엔진을 릴리스 휠로 고정 | Accepted |
| [0013](0013-audited-tesseract-bundle.md) | Windows 설치본에 감사한 Tesseract 실행 파일만 동봉 | Superseded by 0014 |
| [0014](0014-source-built-tesseract.md) | Windows 설치본의 Tesseract를 GPL·LGPL 없이 소스에서 빌드 | Accepted |
| [0015](0015-dependency-license-gate.md) | 설치본에 들어가는 의존성의 GPL·LGPL 검사 | Accepted |
| [0016](0016-macos-lxml-system-libraries.md) | macOS의 lxml을 시스템 라이브러리로 소스 빌드 | Accepted |
