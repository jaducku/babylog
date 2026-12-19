# baby-log

MCP 전용 아기 수유·기저귀 기록 SaaS. 구조·기능·배포는 README.md 참고.

## 구조

- Turborepo + npm workspaces 모노리포. 코드는 모두 TypeScript로 쓴다(스크립트·도구 포함).
- `apps/server`(사용자용 MCP 서버 + 포털·콘솔), `apps/operator`(운영자용 MCP 서버), `apps/keycloak`(Keycloak 이미지·kc-sync),
  `packages/core`(DB·도메인 로직), `packages/mcp-kit`(MCP HTTP 배선), `packages/ui`(shadcn 컴포넌트·테마), `packages/tsconfig`, `tools/brand`.
- 의존성은 루트에서 `npm install`(lockfile은 루트 `package-lock.json` 하나). 워크스페이스 패키지는 `"@babylog/<이름>": "*"`로 참조한다.
- 운영자 전용 기능은 `apps/operator`에 둔다. 사용자용 서버에 운영자 도구를 넣지 않는다.

## 브랜치 규칙

- `main`: 운영(배포) 브랜치. `dev`에서 확인이 끝난 변경만 머지한다. `main`에 직접 커밋하지 않는다.
- `dev`: 개발 통합 브랜치. 모든 작업 브랜치는 `dev`에서 파생하고 `dev`로 머지한다.
- 작업 브랜치: `dev`에서 만들고, 끝나면 `dev`로 PR/머지한다.

## 배포 (Railway)

- 프로젝트: `baby-log` (워크스페이스 SRM-DEV)
- 환경은 `production` 하나만 쓴다. `main` 브랜치에서 배포한다.
- 배포는 Railway GitHub 자동 배포(서비스별 watch patterns)로 하고, "Wait for CI"로 `main` 커밋의 CI(`.github/workflows/ci.yml`)가 통과해야 배포된다.
  배포를 GitHub Actions로 옮기지 않는다. CI 워크플로의 `main` 푸시 트리거를 빼지 않는다.
- 서비스: `server`, `operator`(둘 다 Root Directory `/`, 설정 `apps/<앱>/railway.json`), `keycloak`(Root Directory `apps/keycloak`), `Postgres`, `Postgres-Keycloak`.
- `dev` 브랜치는 Railway에 배포하지 않는다.

## 개발 메모

- 기록 입력·수정은 MCP(도구와 MCP App `apps/server/ui`)로만 한다. 웹은 사용자 포털(보기 전용 리포트)과 운영자 어드민 콘솔만 제공한다.
- **운영자는 사용자 데이터를 볼 수 없다.** 어드민 기능은 `asOperator()`(DB 역할 `babylog_operator`)로만 조회하고,
  이 역할에는 `tool_calls`와 `operator_*` 뷰 외의 권한을 주지 않는다. 호출 이력·서버 로그에는 도구 인자, 결과,
  오류 메시지를 남기지 않는다(오류는 `UserError`의 `code`만). 로그는 `logError()`로 남긴다.
- 도구는 적게 유지한다. 새 기능은 기존 도구의 인자/액션으로 먼저 넣을 수 있는지 본다.
- 인증은 Keycloak(렐름 `baby-log`)이 맡고, MCP 서버는 JWT의 `iss`와 `aud`(= `PUBLIC_URL/mcp`)만 검증한다.
- Keycloak 렐름 변경은 `apps/keycloak/src/sync.ts`에 넣는다(매 시작 시 적용). `baby-log-realm.json`은 첫 부팅 시드일 뿐이다.
- DB 스키마 변경은 `packages/core/src/db.ts`의 `migrations` 배열 끝에 새 항목을 추가한다. 기존 항목은 고치지 않는다.
- 화면은 shadcn/ui(브랜드 코랄 + 무채색 테마, 라이트/다크)로 만든다. 색은 하드코딩하지 말고 테마 토큰을 쓴다. 컴포넌트는 `packages/ui/src/components`, 테마 토큰은 `packages/ui/src/theme.css` 하나를
  MCP App·포털·콘솔·Keycloak 로그인 테마가 같이 쓴다. 테마나 로그인 템플릿 클래스를 바꾸면 `npm run build:kc-css` 결과를 커밋한다.
- 화면은 모바일 퍼스트: 390px 폭에서 먼저 확인하고, 누르는 요소는 44px 이상, 입력 글자는 16px 이상으로 둔다.
  표는 `sm` 미만에서 `StackList`(`apps/server/src/web/layout.tsx`)로 바꿔 보여 주고 표는 `containerClassName="hidden sm:block"`으로 숨긴다(좌우 스크롤 금지).
- 변경 후 루트에서 `npm run check`(전체 타입 검사 + 분유 목록 CSV 검증)와 `npm run build`, 가능하면 로컬 스택에서 `apps/server`의
  `npm run smoke`(MCP), `npm run smoke:ui`(MCP App), `npm run smoke:web`(포털·콘솔)으로 확인한다.
