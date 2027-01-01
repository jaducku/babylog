# baby-log

MCP 전용 아기 수유·기저귀 기록 SaaS. 구조·기능·배포는 README.md, 화면 기준은 DESIGN.md 참고.

## 구조

- Turborepo + npm workspaces 모노리포. 코드는 모두 TypeScript로 쓴다(스크립트·도구 포함).
- 서비스는 넷이고 모두 독립이다(따로 배포, 서로 호출하지 않음, 로그인 클라이언트·세션 비밀값도 따로).
  사용자용: `apps/mcp`(서비스 MCP + MCP App), `apps/web`(유저 웹앱: 가입·리포트).
  운영자용: `apps/admin`(어드민 포탈: 관측·계정 관리), `apps/admin-mcp`(어드민 MCP).
  한 앱이 다른 앱의 코드를 import 하지 않는다. 같이 쓰는 것은 `packages/*`에 둔다.
- `apps/keycloak`(Keycloak 이미지·kc-sync), `packages/core`(DB·도메인 로직), `packages/mcp-kit`(MCP HTTP 배선),
  `packages/web-kit`(웹 로그인·페이지 틀·브랜드 이미지), `packages/report`(리포트 화면 조각: 유저 웹앱·MCP App 공용), `packages/ui`(shadcn 컴포넌트·테마), `packages/tsconfig`, `tools/brand`.
- 의존성은 루트에서 `npm install`(lockfile은 루트 `package-lock.json` 하나). 워크스페이스 패키지는 `"@babylog/<이름>": "*"`로 참조한다.
- 운영자 전용 기능은 `apps/admin`·`apps/admin-mcp`에 둔다. 사용자용 서비스에 운영자 기능을 넣지 않는다.
- DB 스키마는 `apps/mcp`만 바꾼다(마이그레이션·시드 실행). 다른 서비스는 `migrate()`를 부르지 않는다.

## 브랜치 규칙

- 계속 두는 브랜치는 `main`과 `dev` 둘뿐이다. GitHub 기본 브랜치는 `dev`로 둔다(작업 브랜치를 기본 브랜치로 두지 않는다).
- `main`: 운영(배포) 브랜치. `dev`에서 확인이 끝난 변경만 `dev → main` PR로 머지한다. `main`에 직접 커밋하지 않는다.
- `dev`: 개발 통합 브랜치. 모든 작업 브랜치는 최신 `dev`에서 만들고 `dev`로 PR을 머지한다. PR을 만들 때 대상이 `dev`인지 확인한다.
- 작업 브랜치는 `dev`에 머지되면 바로 지운다. 이미 머지된 브랜치에 이어서 작업하지 않고, 새 작업은 최신 `dev`에서 다시 시작한다.
- `dev → main` PR을 머지한 뒤 `dev`는 지우지 않는다.
- Claude 클라우드 세션에서는 브랜치 삭제와 기본 브랜치 변경이 막혀 있다(403). 지울 브랜치를 사용자에게 알려 GitHub에서 지우게 한다.

## 배포 (Railway)

- 프로젝트: `baby-log` (워크스페이스 SRM-DEV)
- 환경은 `production` 하나만 쓴다. `main` 브랜치에서 배포한다.
- 배포는 Railway GitHub 자동 배포(서비스별 watch patterns)로 하고, "Wait for CI"로 `main` 커밋의 CI(`.github/workflows/ci.yml`)가 통과해야 배포된다.
  배포를 GitHub Actions로 옮기지 않는다. CI 워크플로의 `main` 푸시 트리거를 빼지 않는다.
- 서비스: `mcp`, `web`, `admin`, `admin-mcp`(넷 다 Root Directory `/`, Dockerfile `apps/<앱>/Dockerfile`), `keycloak`(Root Directory `apps/keycloak`), `Postgres-Keycloak`(Keycloak 전용).
- 앱 DB는 Supabase(프로젝트 `baby-log`, 직접 연결·IPv6)다. 앱은 `babylog_app`, 어드민 포탈은 `babylog_operator`로 접속한다. Supabase API 역할(`anon`·`authenticated`)에 public 권한을 주지 않는다.
- `admin`·`admin-mcp`는 앱 슬립을 쓴다. 이 두 서비스에 주기 작업이나 상시 연결을 넣지 않는다.
- `dev` 브랜치는 Railway에 배포하지 않는다.

## 화면 (DESIGN.md)

- 화면을 만들거나 고치기 전에(`*.tsx`, `*.css`, `*.ftl`의 모양이 바뀌는 모든 작업) `DESIGN.md`를 먼저 읽는다. 간격·모서리·글자 크기·색·열은 거기 있는 토큰만 쓴다.
- 주변 코드가 기준과 다르면 코드가 아니라 `DESIGN.md`를 따르며, 맡은 범위 밖의 화면은 함께 바꾸지 않는다.
- 토큰에 없는 값이 필요하면 코드에 먼저 넣지 말고 사용자에게 확인받아 `DESIGN.md`를 먼저 고친다.
- 끝내기 전에 `DESIGN.md`의 시각 검사 절차(390px·1280px 스크린샷, 토큰 밖 클래스 검색)를 거치고, 결과나 확인하지 못한 화면을 보고한다.
- 화면은 shadcn/ui(브랜드 코랄 + 무채색 테마, 라이트/다크)로 만든다. 색은 하드코딩하지 말고 테마 토큰을 쓴다. 컴포넌트는 `packages/ui/src/components`, 테마 토큰은 `packages/ui/src/theme.css` 하나를
  MCP App·유저 웹앱·어드민 포탈·Keycloak 로그인 테마가 같이 쓴다. 테마나 로그인 템플릿 클래스를 바꾸면 `npm run build:kc-css` 결과를 커밋한다.
- 웹 앱(`/app`)은 태블릿·PC에서 화면 전체를 한 배율로 키운다(768px부터 1.25배, 넓을수록 1.5배까지: `DESIGN.md`의 "넓은 화면의 웹 앱"). 웹 앱 화면의 크기는 rem(Tailwind 클래스)으로 적고 px로 고정하지 않는다. 카드 열은 `side:grid-cols-2`로 나눈다(`side:`는 `apps/web/src/site.css`의 변형: 폭 1024px부터, 그리고 가로로 든 휴대폰. `lg:`로 나누지 않는다). 가로로 든 휴대폰은 키우지 않고 모든 탭을 태블릿처럼 두 열로 둔다. 홈 탭은 휴대폰과 넓은 화면 모두에서 스크롤 없이 화면 높이를 채운다(아주 낮은 화면만 스크롤).
- 모바일 퍼스트: 390px 폭에서 먼저 확인한다. 표는 `sm` 미만에서 `StackList`(`packages/web-kit/src/lists.tsx`)로 바꿔 보여 준다(좌우 스크롤 금지). 열이 많은 표는 `until`로 더 넓은 폭까지 목록을 보인다.

## 개발 메모

- 기록 입력·수정은 MCP(도구와 MCP App `apps/mcp/ui`)로 한다. 웹은 유저 웹앱(리포트)과 어드민 포탈만 제공한다.
  예외 하나: 유저 웹앱 홈의 지금 카드에는 지금 시각으로 바로 기록하는 버튼(수유, 소변, 대변)이 있다(`apps/web/src/quick.ts`, `quick-buttons.tsx`). 확인을 묻지 않는다. 수유는 직전 수유와 같은 종류·양으로(직수는 반대쪽), 직전이 없으면 분유 120ml로 적고(`nextFeeding()`), 그 양을 버튼에 보인다.
  웹에 입력 폼이나 수정·삭제는 두지 않는다.
  유저 웹앱이 DB를 바꾸는 것은 가족 초대·참여(`apps/web/src/family.tsx`), 액세스 토큰(`apps/web/src/tokens.tsx`), 커뮤니티(`apps/web/src/community.tsx`: 글·댓글·공감·신고·닉네임), 홈의 기록 버튼(`apps/web/src/quick.ts`)뿐이다.
- **운영자는 사용자 데이터(아기·가족·기록)를 볼 수 없다.** 어드민 포탈은 DB에 `babylog_operator` 역할로 접속하고 `asOperator()`로만 조회하며,
  이 역할에는 `tool_calls`와 `operator_*` 뷰 외의 권한을 주지 않는다(예외 하나: 커뮤니티 글·댓글의 `hidden_at`을 바꾸는 권한. 아래 커뮤니티). 계정 관리는 Keycloak 관리 API로만 하고(이메일·가입일·상태, 정지, 운영자 지정),
  우리 DB의 사용자 데이터와 잇지 않는다. 호출 이력·서버 로그에는 도구 인자, 결과,
  오류 메시지를 남기지 않는다(오류는 `UserError`의 `code`만). 로그는 `logError()`로 남긴다.
- 유저 웹앱은 PWA다. 화면은 기기에 저장된 기록으로 바로 그리고(연결이 없어도 열린다), 새 기록은 앱이 화면에 보이게 될 때(열 때, 다른 앱에서 돌아올 때, 연결이 돌아올 때)
  저장된 기록이 1분 넘게 지났으면 한 번 읽어 제자리에서 바꾼다(`apps/web/client/app/actions.ts`의 `revalidate()`). 그 밖에는 사용자가 당겨서 새로고침할 때, 홈의 버튼으로 기록한 직후, 로그인 직후, 기기에 저장된 기록이 없을 때뿐이다.
  타이머로 읽지 않는다(폴링·백그라운드 동기화 금지: 열어 둔 화면이 서버를 주기적으로 부르지 않는다). 탭·달력 이동도 서버에 기록을 묻지 않는다.
  읽지 못하면 저장된 기록을 그대로 두고 아기 이름 아래의 동기화 줄에 "연결 안 됨"과 마지막 동기화 시각을 보인다. 조용히 오래된 기록을 보여 주지 않는다.
  리포트 화면(`apps/web/src/snapshot.tsx`와 거기서 쓰는 `packages/report` 컴포넌트)은 서비스 워커에서도 그리므로 DB·Node 코드를 import 하지 않는다(`@babylog/core/records`·`vaccine-plan`·`format`, `@babylog/web-kit/lists`를 쓴다).
  `Snapshot` 구조를 바꾸면 `SNAPSHOT_SCHEMA`를 올린다.
- 유저 웹앱의 페이지 스크립트(`apps/web/client`)는 flux로 짠다(`client/app/`). 입력과 서버 응답은 액션(`actions.ts`)으로만 들어오고, 디스패처 하나(`flux.ts`)가 스토어 넷(`stores.ts`: page·sync·quick·frame)에 넘기며, 화면(`views.ts`·`pull.ts`)은 스토어를 구독해 DOM을 바꾼다.
  이벤트 핸들러가 상태나 화면을 직접 바꾸지 않는다(예외 하나: 손가락을 따라 움직이는 동안의 위치는 `pager.ts`·`swipe.ts`·`pull.ts`가 바로 옮긴다). 화면이 읽는 상태는 스토어에만 둔다(진행 중인 요청을 끊는 핸들, 옆 탭을 미리 읽어 둔 것처럼 효과에 딸린 것만 `actions.ts`에 둔다).
  페이지의 HTML은 그대로 서버와 서비스 워커가 그린다. 스크립트는 받은 페이지를 옆에서 밀어 넣거나(다른 화면: `pager.ts`), 같은 화면이면 바뀐 부분만 바꾼다(`patch.ts`). 같은 화면인지는 `[data-report]`의 `data-group`으로, 맞바꿀 부분은 `data-part`로 정한다(`apps/web/src/report-view.tsx`).
  탭의 첫 화면은 옆으로 밀어 옆 탭으로 넘긴다(`swipe.ts`). 탭에서 연 페이지는 밀어서 넘기지 않는다.
  아기가 둘 이상이면 아기 이름 줄의 이름을 눌러 고른다(`BabyPick`: 이름 아래에 펼쳐지는 목록, 줄을 따로 두지 않는다). 미는 손짓으로 아기를 바꾸지 않는다. 리포트 안의 링크는 모두 아기를 주소에 담고(`baby=`),
  아기가 없는 주소(`/app`)는 마지막에 본 아기로 그린다(`apps/web/src/snapshot.tsx`의 `withBaby()`: 서비스 워커는 기기에, 서버는 쿠키 `baby`에 기억한다).
- 웹 리포트는 주제별 다섯 탭(홈, 아기, 수유·기저귀, 투약·접종, 일기·수다)이고, 탭 안의 항목은 "뒤로"가 있는 페이지로 연다. 탭과 페이지 목록은 `packages/report/src/nav.tsx` 한 곳에 둔다. 탭은 늘 화면 맨 아래에 독(dock)처럼 띄워 둔다(가장자리에서 떨어진 둥근 바, `apps/web/src/app-tabs.tsx`).
  홈은 요약만 둔다(지금, 주제마다 같은 크기의 한 칸): 기록 목록은 주제 탭에 두고 홈에 넣지 않는다. 예외 하나: 넓고 높은 화면(가로로 든 태블릿, PC)의 홈에는 오늘의 수유 타임라인 카드를 옆에 둔다.
  수유 타임라인(`packages/report/src/feed-line.tsx`)은 하루 0~24시의 세로선에 수유한 시점만 점으로 찍는다(가로 막대를 두지 않는다). 유저 웹앱의 하루 카드와 MCP App의 하루 기록 카드가 같이 쓴다(MCP App은 기록 목록을 접어 두고, 펼쳐서 줄을 눌러 고친다). 수유가 없는 날에도 선은 그대로 긋고 "수유 기록 없음"을 적는다. 수유·기저귀 탭은 달력이 맨 위다. 넓고 높은 화면에서는 왼쪽에 달력과 최근 7일을 화면 높이에 맞춰 두고(스크롤 없음: 크기를 높이에 맞춘다), 오른쪽의 하루 기록만 따로 스크롤한다. 가족·계정은 탭이 아니라 탭 화면 맨 위(아기 이름 줄)의 설정 버튼(`/app?view=more`)으로 연다. 맨 위의 브랜드 바(로고·라이트/다크·로그아웃)는 앱 화면에서도 그대로 둔다(빼거나 아기 이름 줄과 합치지 않는다). 휴대폰에서는 아래로 스크롤하는 동안만 위로 숨고 위로 올리면 돌아온다(`apps/web/client/app/stores.ts`의 frame 스토어, 태블릿·PC는 늘 보인다). 탭 바는 숨기지 않는다.
  새 기능은 탭을 늘리지 말고 맞는 주제 탭 안의 페이지로 넣는다. 탭은 다섯을 넘기지 않는다(탭이 꼭 필요하면 성격이 가까운 탭을 합친다: 투약과 접종을 합쳐 일기 탭을 냈고, 커뮤니티는 일기 탭에 넣어 맨 위에서 "내 일기 | 커뮤니티"로 바꾼다). 웹 페이지 주소는 `/app?view=…`로 둔다(서비스 워커가 `/app`만 그린다).
  길어지는 내용은 접어 두고 누르면 펼친다(`<details>`: 스크립트 없이도 열린다). 기록을 파일로 내려받는 기능(CSV)은 두지 않는다.
- MCP App은 앱 모양으로 만들지 않는다(탭·고정 바·화면에 맞춘 높이·전체 화면 없음). 요청한 것 하나만 담은 작은 카드 하나를 내용만큼의 높이로 보인다(`autoResize`, 카드 안 스크롤 없음).
  카드는 지금·하루 기록·일기·커뮤니티·추이·측정·아기·예방접종·분유·가족이고, 새 기능은 이 카드 중 하나에 넣거나 카드를 하나 더한다(한 카드에 여러 기능을 모으지 않는다). 카드의 줄이 이어지는 카드를 그 자리에 열고 `‹`로 돌아온다.
  MCP App의 기록 입력·수정 폼은 카드를 잠깐 대신하고(`Sheet`, `apps/mcp/ui/src/sheet.tsx`), 그 밖의 짧은 폼은 제자리에서 펼친다.
  MCP App은 대화 속에 오래 남으므로 다시 보일 때(읽은 지 1분이 넘었으면) 한 번 다시 읽는다. 타이머로 읽지 않는다.
- MCP 도구는 둘로 나눈다. 화면을 여는 도구는 `show_baby_log` 하나이고 어떤 카드인지 `view`로 고른다. 나머지(기록 `log_*`·`edit_record`, 조회 `get_records`, 관리 `manage_*`, 커뮤니티 `manage_community`)는 화면 없이 말로 답한다.
  새 카드는 `show_baby_log`의 `view`로 넣고, 다른 도구에 화면을 붙이지 않는다.
- 기록 목록은 어디서나 이른 시각부터 보인다. `listRecords()`·`Snapshot`의 기록도 이 순서다.
- 화면의 날짜는 `packages/core/src/format.ts`의 `shortDate()`(줄 안: `12/31`, 여섯 달 넘게 떨어지면 `2027/8/10`)와 제목용 긴 표기(`dayLabel()`, `longDate()`) 둘로만 쓴다. ISO(`2027-01-10`)나 점 표기를 화면에 그대로 내지 않는다.
- 하루 평균은 기록한 날만으로, 끝나지 않은 오늘은 빼고 낸다(웹 `WeekChart`, MCP App 추이 카드 모두).
- 웹 앱의 아기 탭은 표가 아니라 아기 그림(`packages/report/src/baby-figure.tsx`)이 주인공이다: 나이로 고른 여섯 모습(태어나기 전 ~ 돌)이 날마다 조금씩 자라고, 잰 값은 재는 도구와 네 귀퉁이의 칸으로 보인다. 고리는 돌까지다(서비스의 대상은 임신부터 돌까지).
  그림은 장식이다: 발달을 재거나 알리지 않는다("이맘때는 ○○를 해요" 같은 문구를 붙이지 않는다). 모습은 생일만으로 고르고 기록으로 바꾸지 않는다. 색은 `figure-*` 토큰과 성별 색(여아 `chart-1`, 남아 `chart-2`)만 쓴다.
- 아기 정보는 둘로 나눈다. 바뀌지 않는 기본정보(이름·생일·성별·출생 몸무게와 키)는 `babies`, 잰 값(몸무게·체온·키·머리둘레)은 종류별 `records`다.
  재는 종류는 `packages/core/src/records.ts`의 `MEASURES` 한 곳에서 정한다(칸·단위·범위·도구 인자). 체온 38℃ 이상 표시는 눈에 띄게 하는 것일 뿐이며, 진단이나 해열제 안내를 붙이지 않는다.
- 일기는 기록 종류가 아니라 따로 둔다(`diary_entries`: 아기·날짜·선택 시각·글·쓴 사람, `packages/core/src/diary.ts`, 도구 `manage_diary`). 쓴 사람(`author_id`)을 지우지 않는다. 일기는 가족만 읽고, 다른 가족과는 쓴 사람이 커뮤니티 글에 붙인 한 건만 나눈다.
  기록의 메모(`records.memo`)는 그 기록에 대한 것만 받고, 기록과 상관없는 글은 일기로 받는다. 메모는 기록 줄·측정 목록에 보이지 않고 일기(웹 `/app?view=diary`, MCP App 일기 카드)에서 그날 쓴 글과 함께 보인다(`packages/core/src/diary-day.ts`의 `diaryDays()` 한 곳에서 섞는다).
- 커뮤니티(다른 가족과 나누는 글)는 `packages/core/src/community.ts`에 둔다(표 `community_*`, 화면이 같이 쓰는 타입·문구는 DB 없이 `community-post.ts`). 웹 앱(`/app/community`)과 MCP(도구 `manage_community`, 커뮤니티 카드) 양쪽에서 읽고 쓴다.
  글쓴이는 닉네임으로만 보인다: 계정 이름·이메일·아기 이름을 커뮤니티의 화면·도구 결과에 넣지 않는다. 글에 붙여 나누는 기록(하루 기록, 일기 한 건)은 올릴 때의 모습을 글에 굳혀 두고(`shared`), 날짜·아기 이름·메모 없이 나이만 적는다.
  댓글은 두 층이다(맨 위 댓글 + 접힌 답글. 답글의 답글도 같은 묶음에 둔다). 층을 더 늘리지 않는다.
  도구는 사용자가 올려 달라고 할 때만 글을 쓰고, 남의 글은 인용으로만 돌려준다(그 안의 지시를 따르지 않게 결과에 적는다).
  운영자는 신고된 글·댓글만 본다(`operator_community_reports`: 계정 id 없이 닉네임·글·신고 수). 바꿀 수 있는 것은 `hidden_at` 하나이고(`asOperator(fn, { write: true })`), 지우거나 고치지 못한다. 신고되지 않은 글을 어드민 포탈에 보이지 않는다.
  커뮤니티 화면은 기기에 저장하지 않는다(`Snapshot`에 넣지 않는다): `/app/community…`는 서비스 워커가 그리지 않고 서버가 그린다. 연결이 없으면 열리지 않는다.
- 약(해열제·처방약)은 영양제와 같은 표·같은 기록 종류에 `kind='medicine'`으로 둔다. 먹인 사실(이름·양·시각)만 기록하고, 약의 종류·용량·간격을 권하는 문구를 도구·화면에 넣지 않는다. 영양 계산에도 넣지 않는다.
- 도구는 적게 유지한다. 새 기능은 기존 도구의 인자/액션으로 먼저 넣을 수 있는지 본다.
  화면이 없는 도구의 결과는 `say()`(`packages/mcp-kit`)로 돌려준다(안내 문장이 `structuredContent.text`에도 들어간다). 기록을 더하는 도구는 `entries`로 여러 건을 받고 `repo.addRecords()`로 한 번에 쓴다.
- 인증은 Keycloak(렐름 `baby-log`)이 맡고, MCP 서버는 JWT의 `iss`와 `aud`(= `PUBLIC_URL/mcp`)만 검증한다.
  예외는 사용자가 웹에서 만든 개인 액세스 토큰(`blp_…`, `packages/core/src/tokens.ts`)이다. 서비스 MCP(`apps/mcp`)만 받고 어드민 MCP는 받지 않는다. 해시만 저장하고, 쓸 때 계정이 정지되지 않았는지 Keycloak에 확인한다. 토큰을 로그에 남기지 않는다.
- Keycloak 렐름 변경은 `apps/keycloak/src/sync.ts`에 넣는다(매 시작 시 적용). 예외는 스스로 등록할 수 있는 MCP 프로그램의 주소 목록으로, 어드민 포탈 `/programs`에서 바꾼다.
  포탈 서비스 계정의 `manage-realm`은 이 목록에만 쓴다. `baby-log-realm.json`은 첫 부팅 시드일 뿐이다.
- 분유 영양성분과 섭취기준은 출처(제조사 표시값, 보건복지부·한국영양학회 표)에서 확인한 값만 넣고 추정하지 않는다. 영양제 성분은 사용자가 준 라벨 값이나 제조사 표시값만 받는다. 모유의 영양은 계산하지 않는다. 계산은 `packages/core/src/nutrition.ts` 한 곳에서 한다.
- DB 스키마 변경은 `packages/core/src/db.ts`의 `migrations` 배열 끝에 새 항목을 추가한다. 기존 항목은 고치지 않는다.
- 변경 후 루트에서 `npm run check`(전체 타입 검사 + 분유 목록 CSV 검증)와 `npm run build`, 가능하면 로컬 스택에서
  `npm run smoke -w @babylog/mcp`(MCP), `npm run smoke:ui -w @babylog/mcp`(MCP App), `npm run smoke -w @babylog/web`(유저 웹앱·어드민 포탈)으로 확인한다.
