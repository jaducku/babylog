# baby-log

MCP 전용 아기 수유·기저귀 기록 SaaS. 구조·기능·배포는 README.md 참고.

## 브랜치 규칙

- `main`: 운영(배포) 브랜치. `dev`에서 확인이 끝난 변경만 머지한다. `main`에 직접 커밋하지 않는다.
- `dev`: 개발 통합 브랜치. 모든 작업 브랜치는 `dev`에서 파생하고 `dev`로 머지한다.
- 작업 브랜치: `dev`에서 만들고, 끝나면 `dev`로 PR/머지한다.

## 배포 (Railway)

- 프로젝트: `baby-log` (워크스페이스 SRM-DEV)
- 환경은 `production` 하나만 쓴다. `main` 브랜치에서 배포한다.
- `dev` 브랜치는 Railway에 배포하지 않는다.

## 개발 메모

- 화면은 MCP App(`server/ui`)으로만 제공한다. 별도 웹 페이지를 만들지 않는다.
- 도구는 적게 유지한다. 새 기능은 기존 도구의 인자/액션으로 먼저 넣을 수 있는지 본다.
- 인증은 Keycloak(렐름 `baby-log`)이 맡고, MCP 서버는 JWT의 `iss`와 `aud`(= `PUBLIC_URL/mcp`)만 검증한다.
- DB 스키마 변경은 `server/src/db.ts`의 `migrations` 배열 끝에 새 항목을 추가한다. 기존 항목은 고치지 않는다.
- 변경 후 `npm run typecheck`, 가능하면 로컬 스택에서 `npm run smoke`로 확인한다.
