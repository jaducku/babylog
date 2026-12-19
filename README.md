# Baby Log

아기 수유·기저귀 기록을 가족이 함께 남기는 **MCP 전용 SaaS**. Claude 같은 MCP 클라이언트에 커넥터로 연결해서
말로 기록하고, 기록 화면은 MCP App(대화 안에 뜨는 UI)으로 제공한다. 웹은 기록을 입력하지 않는다: 서비스 소개·가입과
보기 전용 리포트(사용자 포털), 운영자용 관측 화면(어드민 콘솔)만 있다.

## 구성

```
Claude (커스텀 커넥터)
  │  OAuth 2.1 (PKCE, 동적 클라이언트 등록)
  ├──────────────► apps/keycloak   Keycloak 렐름 baby-log: 회원가입·로그인·토큰 발급
  │  Bearer JWT
  ├──────────────► apps/server     사용자용 MCP 서버 (Streamable HTTP, /mcp) + MCP App UI
  │                     └────► Postgres (가족·아기·기록, 분유 목록)
  └──────────────► apps/operator   운영자용 MCP 서버 (/mcp, 렐름 역할 admin만) ──► 같은 Postgres

브라우저 ──► apps/server  /  /app  /admin   (Keycloak 로그인 → httpOnly 세션 쿠키, 토큰은 서버에만)
```

사용자용과 운영자용 MCP 서버는 Railway 서비스도 따로다. 둘 다 같은 Keycloak 렐름의 토큰을 받고, 각자 자기 주소(`PUBLIC_URL/mcp`)를
`aud`로 검사한다. 운영자 서버는 토큰의 `realm_access.roles`에 `admin`이 없으면 403으로 막는다.

| 경로 | 내용 |
|---|---|
| `/` | 서비스 소개, 회원가입·로그인, 커넥터 주소 |
| `/connect`, `/privacy`, `/terms` | 연결 방법, 개인정보 처리방침, 이용약관 |
| `/app` | 내 가족 리포트(보기 전용): 마지막 수유·기저귀, 7/30일 그래프와 일별 표, 날짜별 기록, CSV 내보내기 |
| `/admin` | 운영 콘솔(렐름 역할 `admin`만): 대시보드, 도구별 통계·오류 코드, 호출 이력, 사용자 활동 |

Turborepo + npm workspaces 모노리포이고, 코드는 모두 TypeScript다.

| 폴더 | 내용 |
|---|---|
| `apps/server` | 사용자용 MCP 서버(`@babylog/server`). `src/` 서버·포털·운영 콘솔, `ui/` MCP App 화면(React, 단일 HTML로 번들) |
| `apps/operator` | 운영자용 MCP 서버(`@babylog/operator`). 분유 목록 관리 도구 `manage_formula_catalog` |
| `apps/keycloak` | Keycloak 이미지. `baby-log-realm.json`은 첫 부팅 시드, `src/start.ts`가 Keycloak을 띄운 뒤 `src/sync.ts`(kc-sync)로 매 시작 시 렐름 설정을 맞춘다(Bun으로 단일 실행 파일 `kc-start`). `theme/baby-log`은 로그인 화면 테마 |
| `packages/core` | 두 MCP 서버가 같이 쓰는 도메인: DB 연결·마이그레이션(`db.ts`), 토큰 검증, 호출 이력, 기록·분유 로직, 분유 목록(`catalog.ts`, 시드 `data/formula_catalog.csv`) |
| `packages/mcp-kit` | MCP 서버 공통 HTTP 배선: OAuth 보호 리소스 메타데이터, Bearer 검증·401/403, 호출 이력, 도구 오류 처리 |
| `packages/ui` | shadcn/ui 컴포넌트와 테마 토큰(`theme.css`). MCP App·포털·콘솔·Keycloak 로그인 테마가 같이 쓴다 |
| `packages/tsconfig` | 공통 `tsconfig` |
| `tools/brand` | 브랜드 이미지 생성 스크립트 |
| `docker-compose.yml` | 로컬 개발용 Postgres + Keycloak |

내부 패키지는 `tsc`로 `dist`에 빌드하고(`turbo run build`가 의존 순서대로), 개발 중(`tsx --conditions=development`)에는
빌드 없이 `src`를 바로 읽는다.

## 기능

MCP 도구 (모델이 쓰는 것):

| 도구 | 하는 일 |
|---|---|
| `show_baby_log` | 기록 화면(MCP App) 열기: 마지막 수유/기저귀 경과, 하루 요약, 타임라인, 빠른 기록 |
| `log_feeding` | 수유 기록: 분유·유축(ml) / 직수(좌·우·양쪽, 분). 분유는 등록한 제품(`formula`, 생략하면 마지막에 쓴 제품) |
| `log_diaper` | 기저귀 기록: 소변·대변·둘 다, 대변 색·상태 |
| `get_records` | 기간별 기록 조회 + 화면: `type=feeding` 수유 화면(양·횟수·직수, 기간이면 일별 차트), `type=diaper` 기저귀 화면(소변·대변 구분, 일별 차트) |
| `edit_record` | 기록 수정·삭제 |
| `manage_formula` | 분유 기준정보 + 화면: 분유 목록 찾기(`catalog`), 제품 등록·수정·빼기(구매가격·용량·조유 기준 포함), 통 추가(통별 유통기한), 개봉·다 씀, 통 수정·삭제, 재고·임박 알림 |
| `manage_family` | 가족 만들기, 아기 추가·수정, 초대 코드 발급, 코드로 참여, 나가기 |

운영자용 MCP 서버(`apps/operator`)의 도구는 `manage_formula_catalog`(분유 목록 찾기·추가·수정·숨기기) 하나다.

`get_dashboard`는 화면 전용 도구(`visibility: ["app"]`)라 모델에게는 보이지 않는다.

기록 화면(MCP App):

- 휴대폰 폭 기준의 한 화면: 마지막 수유·기저귀 경과, 큰 기록 버튼 두 개, 날짜별 목록. 행을 누르면 수정·삭제.
- 새 수유는 직전 수유를 기본값으로 연다(같은 종류·양, 직수는 반대쪽). 대부분 시각만 보고 저장하면 된다.
- 기록 화면의 "마지막 수유/기저귀" 카드를 누르면 최근 7일 수유·기저귀 화면으로 간다. 기간(오늘·7·14·30일)을 바꾸고, 날짜를 누르면 그날 기록을 본다.
- "분유" 화면: 제품별 새 통 개수, 사용 중인 통(개봉일·사용 기한), 새 통 목록(유통기한, D-day)과 개봉·삭제, 통 추가.
  분유 수유 폼에서는 등록한 제품을 고르고(기본값은 직전 제품), 유통기한 임박 알림은 기록 화면 위에도 보인다.
  제품 카드에 1통 가격·용량·100ml당 비용이 보이고, 분유 수유 기록과 오늘 요약에 비용이 붙는다.
- 화면에서 기록·수정하면 `updateModelContext`로 Claude에게 알려서, 이어지는 대화에서 같은 기록을 또 남기지 않게 한다.
- 호스트 테마(라이트/다크)·글꼴·안전 영역(safe area)을 따른다.

- 계정 1개는 가족 1개에 속한다. 초대 코드(8자, 7일, 1회용)로 배우자·조부모가 합류해 같은 기록을 본다.
- 시각은 가족 시간대(기본 `Asia/Seoul`) 기준. `at`은 `HH:MM` 또는 ISO 8601.
- 분유는 가족 단위 기준정보다. 재고 = 아직 안 뜯은 통 수. 수유량으로 재고를 깎지는 않는다.
- 분유 목록(글로벌 기준정보): 국내 판매 분유를 운영자가 모아 둔 `formula_catalog` 테이블(판매 단위 1행: 제품라인×단계×형태×용량).
  가족 데이터가 아니다. `market`은 `kr`(국내 정식 유통)/`import`(해외 직구·병행수입판, 이름에 "(독일판)" 등). `serving_basis`는 조유 기준의
  ml가 물 양(`water`, 유럽판 "4.6g + 물 30ml")인지 완성량(`finished`, 국내판 "1스푼으로 40ml")인지. `notes`는 조사 메모.
  - 관리는 채팅에서 운영자용 MCP 서버로 한다: Claude에 운영자 서버를 커넥터로 따로 연결하고 `admin` 역할 계정으로 로그인하면
    `manage_formula_catalog`를 쓸 수 있다(search/get/save/unlist/relist, save 는 code 기준 추가·부분 수정을 최대 50개 한꺼번에,
    하나라도 틀리면 저장하지 않음). 역할 회수는 토큰이 만료돼야 반영된다.
  - `packages/core/data/formula_catalog.csv`는 첫 데이터(시드)다. 서버가 시작할 때 테이블에 없는 code 만 넣고 있는 행은 건드리지 않는다
    (채팅에서 고친 값이 배포로 덮이지 않는다). CSV를 고치면 `npm run check`로 검증한다(CI도 돌린다).
  - 가족은 `manage_formula(catalog)`로 찾고 `add_product`에 `catalog`(code)를 주면 이름·용량·조유 기준(물/완성량)·개봉 후 사용
    일수를 가족 제품에 복사하고 `formula_products.catalog_id`로 연결한다(복사라서 목록을 고쳐도 지난 비용은 그대로).
    기록 화면의 분유 등록도 목록 검색부터 시작한다.
- 분유 비용: 제품에 용량(g)·조유 기준(분유 g당 물 ml)이 있고 가격을 알면 분유 수유마다
  `수유량 × 분유g ÷ 물ml ÷ 용량 × 가격`(원, 반올림)을 계산해 기록(`records.formula_cost_won`)에 남긴다.
  가격은 통마다 둔다(`formula_cans.price_won`). 수유 날 쓰던 통의 가격을 쓰고, 통에 가격이 없으면 제품의 기본 가격을 쓴다.
  묶음 총액 나누기 같은 해석은 도구가 아니라 에이전트가 한다(도구 인자는 1통 가격 `price` 하나).
  기록 당시 가격 기준이라 가격을 바꿔도 지난 기록은 그대로이고, 비용이 비어 있던 기록만 새 가격으로 채운다.
  수유량이나 제품을 고치면 그 기록은 현재 가격으로 다시 계산한다. 포털 리포트·CSV에도 분유 비용이 나온다.
  새 통을 개봉하면(지정하지 않으면 유통기한이 가장 이른 통) 그 제품의 쓰던 통은 다 쓴 것으로 처리한다.
  사용 기한은 미개봉이면 유통기한, 개봉했으면 유통기한과 개봉일+개봉 후 사용 일수(기본 28일) 중 이른 날.
  알림: 유통기한·사용 기한 지남, 미개봉 통 유통기한 30일 이내, 개봉한 통 사용 기한 3일 이내, 새 통 없음.

## 화면 디자인

세 화면 모두 shadcn/ui 컴포넌트를 쓰고, 브랜드 색은 코랄(Rausch `#ff385c`, 채운 버튼은 흰 글자 대비 4.5:1을 위해 한 단계 짙은
`#de1d4b` / 다크 `#e61e4d`)과 따뜻한 무채색(`#222`·`#6a6a6a`·`#f7f7f7`)이다. 테마 토큰(라이트/다크)은
`packages/ui/src/theme.css` 하나에 있다. 차트 계열은 코랄·파랑·청록 순서.

| 화면 | 구현 | 스타일 빌드 |
|---|---|---|
| MCP App (`apps/server/ui`) | React + shadcn 컴포넌트(`packages/ui`), Radix | Vite + `@tailwindcss/vite`, 단일 HTML |
| 포털·운영 콘솔 (`apps/server/src/web/*.tsx`) | 같은 컴포넌트를 서버에서 `renderToStaticMarkup`으로 그린다(클라이언트 React 없음, CSP `script-src 'self'`) | `apps/server`의 `build:css` → `dist/web/site.css` |
| Keycloak 로그인 (`apps/keycloak/theme/baby-log/login`) | FreeMarker 템플릿(부모 테마 `base`), 클래스는 `apps/keycloak/src/login.css` | `npm run build:kc-css` → 테마의 `resources/css/login.<해시>.css`와 `theme.properties`(커밋한다. 파일 이름이 바뀌어야 브라우저가 새 CSS를 받는다) |

브랜드(베이비로그) 이미지는 `tools/brand/source.png`에서 `npm run brand`(`tools/brand/src/make-assets.ts`, sharp)로 만든다. 결과는
`apps/server/public/brand`(포털 로고·헤더 모노그램, MCP 서버/커넥터·앱 아이콘은 코랄 바탕 흰 모노그램, 파비콘은 작은 크기에서도 읽히는 단순한 "b"(`favicon.svg`·`favicon.ico`)), Keycloak 테마 `resources/img`, `apps/server/ui/src/mark.png`(MCP App)에 커밋한다.

shadcn 컴포넌트는 레지스트리 없이 `packages/ui/src/components`에 직접 둔다. 다크 모드: MCP App은 호스트(Claude)의 `data-theme`,
포털·콘솔은 머리글의 달/해 버튼으로 고른 값(쿠키 `theme`, 서버가 `<html data-theme>`로 렌더링해 깜빡임 없음), 고르지 않았으면
`prefers-color-scheme`을 따른다. Keycloak 로그인은 기기 설정을 따른다. 테마 CSS를 바꾸면 `npm run build:kc-css`로 로그인 테마 CSS도 다시 만들어
커밋한다(CI가 확인한다). 로그인 테마는 kc-sync가 렐름 `loginTheme`으로 지정하고, 계정 콘솔은 기본 테마를 쓴다.

## 로컬 개발

```bash
docker compose up -d                 # Postgres :5432, Keycloak :8180 (admin/admin)
npm install                          # 루트에서 한 번 (모든 워크스페이스)
cp apps/server/.env.example apps/server/.env
cp apps/operator/.env.example apps/operator/.env
npm run build                        # 패키지·MCP App 화면 번들·CSS 빌드 (turbo)
npm run dev                          # 사용자용 MCP 서버 :3000/mcp + 운영자용 :3001/mcp
npm run typecheck                    # 전체 타입 검사 (npm run check 는 분유 목록 CSV 검증 포함)

cd apps/server
npm run smoke                        # 회원가입 → 동의 → 토큰 → 도구 호출까지 전체 흐름 점검 (Playwright)
npm run smoke:web                    # 포털 가입 → 리포트·CSV → admin 역할 부여 → 운영 콘솔에 사용자 데이터가 없는지 점검
npm run smoke:ui                     # 390px 화면에서 MCP App 흐름(시작·기록·수정·삭제·초대)과 Claude 컨텍스트 전달 점검
```

`smoke:ui`는 `apps/server/scripts/ui-harness/`의 최소 MCP Apps 호스트로 화면을 띄운다. `SHOTS=<폴더>`를 주면 화면을 저장한다.
GitHub Actions(`.github/workflows/ci.yml`)는 `dev`·`main` 푸시와 PR마다 `turbo run typecheck build check:catalog`를 돌리고, 커밋된 로그인 테마 CSS가 소스와 같은지 확인한다. 스모크 테스트는 로컬 스택이 필요해 CI에 넣지 않았다.

웹 포털은 http://localhost:3000 에서 열린다.

## 배포 (Railway, 프로젝트 `baby-log`)

`main` 브랜치만 `production` 환경에 배포한다. 배포는 Railway의 GitHub 자동 배포가 한다(GitHub Actions는 검사만 한다):
`main`에 머지되면 Railway가 바뀐 경로(서비스별 watch patterns)에 해당하는 서비스만 빌드·배포하고, 서비스마다 "Wait for CI"를 켜 두어
그 커밋의 CI 워크플로가 통과해야 배포를 시작한다(실패하면 배포하지 않는다). 그래서 CI 워크플로는 `main` 푸시에도 돌아야 한다.

서비스 5개. 두 MCP 서버는 리포 루트를 빌드 컨텍스트로 쓰고(Root Directory `/`),
Dockerfile에서 `turbo prune`으로 자기 앱과 쓰는 패키지만 남겨 빌드한다. 설정 파일(`railway.json`) 경로를 서비스마다 지정한다.

| 서비스 | 소스 | 필수 변수 |
|---|---|---|
| `Postgres` | Railway Postgres | – |
| `Postgres-Keycloak` | Railway Postgres | – |
| `keycloak` | 이 리포, Root Directory `apps/keycloak` | `KC_DB_URL`, `KC_DB_USERNAME`, `KC_DB_PASSWORD`, `KC_HOSTNAME`(공개 URL), `KC_HTTP_PORT=8080`, `KC_BOOTSTRAP_ADMIN_USERNAME`, `KC_BOOTSTRAP_ADMIN_PASSWORD`, `MCP_RESOURCE_URL`(= 서버 공개 URL + `/mcp`), `OPERATOR_MCP_RESOURCE_URL`(= 운영자 서버 공개 URL + `/mcp`) |
| `server` | 이 리포, Root Directory `/`, 설정 파일 `apps/server/railway.json` | `DATABASE_URL`, `PUBLIC_URL`(서버 공개 URL), `OIDC_ISSUER`(= Keycloak 공개 URL + `/realms/baby-log`), `PORTAL_CLIENT_SECRET`, `SESSION_SECRET`(32자 이상) |
| `operator` | 이 리포, Root Directory `/`, 설정 파일 `apps/operator/railway.json` | `DATABASE_URL`(`Postgres`와 같은 DB), `PUBLIC_URL`(운영자 서버 공개 URL), `OIDC_ISSUER` |

웹 로그인은 `keycloak`의 `PORTAL_URL`(= 서버 공개 URL)·`PORTAL_CLIENT_SECRET`과 `server`의 같은 `PORTAL_CLIENT_SECRET`으로 켠다.
`server`에서 선택: `CONTACT_EMAIL`(개인정보 처리방침에 표시), `ADMIN_LOGS_URL`(운영 콘솔의 서버 로그 링크).

운영자 지정: Keycloak 관리 콘솔 → 렐름 `baby-log` → Users → 해당 사용자 → Role mapping → `admin` 부여 후 다시 로그인.
역할 회수는 세션 만료(최대 12시간) 뒤에 반영된다.

렐름 JSON은 **처음 부팅할 때만** 임포트된다. 그 뒤의 렐름 변경(설정·로그인 테마, 사용자 프로필, 클라이언트 스코프, 동적 등록 정책,
`admin` 역할과 토큰의 역할 클레임, MCP 서버별 audience, 포털 클라이언트)은 `apps/keycloak/src/sync.ts`에 적고, Keycloak이 뜰 때마다 kc-sync가 적용한다. kc-sync는
`KC_SYNC_CLIENT_ID`/`KC_SYNC_CLIENT_SECRET`(master 렐름 서비스 계정)이 있으면 그것으로, 없으면 부트스트랩 관리자 계정으로
로그인한다. 포털 클라이언트는 `PORTAL_URL`, `PORTAL_CLIENT_SECRET`이 있을 때만 만든다.

## 운영 관측과 데이터 접근

- 도구 호출마다 `tool_calls`에 시각·사용자 id·도구·결과(`ok`/`user_error`/`rejected`/`server_error`)·오류 코드·소요 시간·클라이언트만
  남긴다. 인자, 결과, 오류 메시지는 남기지 않는다. 90일 지나면 지운다.
- 운영자 조회는 DB 역할 `babylog_operator`로 실행한다. 이 역할은 `tool_calls`와 집계 뷰(`operator_users`, `operator_daily`,
  `operator_totals`)만 읽을 수 있고, 기록·아기·가족·사용자 테이블은 DB가 거부한다. 운영 콘솔(`apps/server/src/web/admin.tsx`)의
  모든 조회는 `asOperator()`를 거친다. 사용자 id는 앞 8자리만 보이고, 이름·이메일은 표시하지 않는다.

## Claude에 연결

Claude → 설정 → 커넥터 → **커스텀 커넥터 추가** → URL에 `https://<server 도메인>/mcp`.
연결하면 Keycloak 로그인/회원가입 화면이 뜨고, 동의 후 바로 쓸 수 있다.

운영자는 같은 방법으로 `https://<operator 도메인>/mcp`를 커넥터로 하나 더 추가하고 `admin` 역할 계정으로 로그인한다.
