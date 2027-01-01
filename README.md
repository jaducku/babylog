# Baby Log

아기 수유·기저귀·측정(몸무게·체온·키·머리둘레)·영양제·약·예방접종 기록을 가족이 함께 남기는 **MCP 전용 SaaS**. Claude 같은 MCP 클라이언트에 커넥터로 연결해서
말로 기록하고, 기록 화면은 MCP App(대화 안에 뜨는 UI)으로 제공한다. 웹은 기록을 입력하지 않는다.

## 구성

서비스는 사용자용 둘, 운영자용 둘이고 넷 다 따로 배포되는 독립 서비스다. 서로 호출하지 않는다.

| | 앱 | 내용 |
|---|---|---|
| 사용자 | `apps/mcp` 서비스 MCP | 가족이 Claude에 연결하는 MCP 서버(`/mcp`)와 MCP App 화면 |
| 사용자 | `apps/web` 유저 웹앱 | 서비스 소개, 가입·로그인, 커넥터 안내, 리포트(홈에서 수유·기저귀를 버튼 한 번으로 기록) |
| 운영자 | `apps/admin` 어드민 포탈 | 서비스 관측(도구 호출 통계·이력·사용자 활동)과 계정 관리. 렐름 역할 `admin`만 |
| 운영자 | `apps/admin-mcp` 어드민 MCP | 운영자가 Claude에 연결하는 MCP 서버(분유 목록 관리). 렐름 역할 `admin`만 |

```
Claude (커스텀 커넥터) ── OAuth 2.1 (PKCE, 동적 클라이언트 등록) ──► apps/keycloak (렐름 baby-log)
  ├─ Bearer JWT ─► apps/mcp        서비스 MCP
  └─ Bearer JWT ─► apps/admin-mcp  어드민 MCP (admin 역할)

브라우저
  ├─► apps/web    유저 웹앱    (Keycloak 클라이언트 baby-log-portal, 세션 쿠키 bl_session)
  └─► apps/admin  어드민 포탈  (Keycloak 클라이언트 baby-log-admin,  세션 쿠키 bla_session) ─► Keycloak 관리 API(계정)

네 서비스 ─► Supabase Postgres 하나(가족·아기·기록, 분유 목록, 호출 이력)
```

- 공유하는 것은 Postgres, Keycloak 렐름, 코드 패키지(`packages/*`)뿐이다. 서비스마다 도메인, 로그인 클라이언트, 세션 비밀값, 배포가 따로다.
- MCP 서버는 각자 자기 주소(`PUBLIC_URL/mcp`)를 토큰의 `aud`로 검사한다. 어드민 MCP는 토큰의 `realm_access.roles`에 `admin`이 없으면 403.
- 스키마는 서비스 MCP(`apps/mcp`)가 맡는다: 마이그레이션, 분유 목록 시드, 오래된 호출 이력 정리를 이 서비스만 한다.
- 어드민 포탈은 DB에 `DATABASE_ROLE=babylog_operator`로 접속한다. 이 역할은 호출 이력과 집계 뷰, 커뮤니티에서 신고된 글만 읽을 수 있어서 기록·아기·가족은 DB가 거부한다.
- 서비스 MCP 주소를 브라우저로 열면 유저 웹앱(`WEB_URL`)으로 보낸다.

유저 웹앱 경로:

| 경로 | 내용 |
|---|---|
| `/` | 서비스 소개, 회원가입·로그인, 커넥터 주소 |
| `/connect`, `/privacy`, `/terms` | 연결 방법, 개인정보 처리방침, 이용약관 |
| `/app/family`, `/join/<코드>` | 가족 초대 링크 만들기·보내기·취소, 구성원 / 초대받아 참여 |
| `/app/tokens` | 개인 액세스 토큰 만들기·목록·폐기 |
| `/app/community`, `/app/community/<글>`, `/app/community/new` | 커뮤니티(일기 탭의 다른 반쪽): 다른 가족의 글 읽기, 글쓰기(하루 기록이나 일기를 함께 나눔), 공감, 댓글·답글, 내 글 지우기, 신고. 기기에 저장하지 않고 열 때마다 서버에서 읽는다 |
| `/app`, `/app?view=…` | 내 가족 리포트. 기록은 홈의 버튼(수유, 소변, 대변)으로 지금 시각에 바로 남기는 것만 되고, 나머지는 보기 전용. 다섯 탭: 홈(아기 이름 옆의 붉은 심장박동 그림, 마지막 수유·기저귀 경과 시간 링과 오늘 누적(먹은 양, 소변·대변 횟수: 평소 간격이 10분 남으면 링의 아이콘이 천천히 깜빡임), 주제마다 같은 크기의 한 칸: 오늘의 값과 한 주의 작은 그림. 가로로 든 태블릿과 PC에서는 그 옆에 오늘의 수유 타임라인), 아기(나이에 따라 자라는 아기 그림을 가운데에 두고, 그 둘레에 재는 도구와 함께 몸무게·체온·키·머리둘레의 마지막 값. 고리는 돌까지 차오르고 여아는 붉은색, 남아는 파란색. 칸을 누르면 그 측정의 그래프. 그 아래 기본정보), 수유·기저귀(맨 위에 달력, 고른 날의 합계(수유량, 기저귀 횟수)·영양과 수유 타임라인(하루 0~24시의 세로선에 수유한 시각마다 점, 옆에 시각·양·텀), 전날·다음 날 버튼, 그날의 일기·메모로 가는 줄, 최근 7일 막대), 투약·접종(오늘 먹인 영양제·약과 챙길 접종. 지난 투약 기록 `view=given`과 국가예방접종 전체 일정 `view=vaccines`는 그 안의 페이지), 일기·수다(내 일기: 한 달씩, 그날 쓴 일기와 기록의 메모를 날짜별로. 맨 위에서 커뮤니티로 바꾼다). 수유가 없는 날에도 타임라인의 선은 그대로 두고 "수유 기록 없음"을 적는다. 가로로 든 태블릿과 PC의 수유·기저귀 탭은 왼쪽에 달력과 최근 7일(화면 높이에 맞춰 스크롤 없음), 오른쪽에 하루 기록(따로 스크롤)을 둔다. 영양 섭취는 접어 두고 누르면 펼친다. 기록의 메모는 기록 줄에 두지 않고 일기 탭(`/app?view=diary`)에서 읽는다. 가로로 든 휴대폰에서는 모든 탭이 태블릿처럼 두 열이 된다(키우지는 않는다). 가족·계정·설치는 아기 이름 줄의 설정 버튼에 있다. 앱을 열거나 다시 볼 때 기록이 1분 넘게 지났으면 한 번 새로 읽고, 휴대폰에서는 맨 위에서 아래로 당겨도 갱신한다 |

어드민 포탈 경로: `/` 대시보드, `/tools` 도구별 통계·오류 코드, `/calls` 호출 이력, `/users` 사용자 활동(id 앞 8자리만), `/accounts` 계정 관리, `/programs` 연결 프로그램, `/community` 커뮤니티 신고(신고된 글·댓글만 보고 가리거나 다시 보이게 함).

Turborepo + npm workspaces 모노리포이고, 코드는 모두 TypeScript다.

| 폴더 | 내용 |
|---|---|
| `apps/mcp` | 서비스 MCP 서버(`@babylog/mcp`). `src/` 서버, `ui/` MCP App 화면(React, 단일 HTML로 번들) |
| `apps/web` | 유저 웹앱(`@babylog/web`) |
| `apps/admin` | 어드민 포탈(`@babylog/admin`). `console.tsx` 관측, `accounts.tsx` 계정 관리, `programs.tsx` 연결 프로그램, `keycloak.ts` Keycloak 관리 API |
| `apps/admin-mcp` | 어드민 MCP 서버(`@babylog/admin-mcp`). 도구 `manage_formula_catalog` |
| `apps/keycloak` | Keycloak 이미지. `baby-log-realm.json`은 첫 부팅 시드, `src/start.ts`가 Keycloak을 띄운 뒤 `src/sync.ts`(kc-sync)로 매 시작 시 렐름 설정을 맞춘다(Bun으로 단일 실행 파일 `kc-start`). `theme/baby-log`은 로그인 화면 테마 |
| `packages/core` | 도메인: DB 연결·마이그레이션(`db.ts`), 토큰 검증, 호출 이력, 기록·분유 로직, 분유 목록(`catalog.ts`, 시드 `data/formula_catalog.csv`) |
| `packages/mcp-kit` | MCP 서버 공통 HTTP 배선: OAuth 보호 리소스 메타데이터, Bearer 검증·401/403, 호출 이력, 도구 오류 처리 |
| `packages/web-kit` | 웹앱 공통: Keycloak 로그인과 세션 쿠키(`auth.ts`), 페이지 틀(`layout.tsx`), 차트, 정적 경로, 브랜드 이미지(`public/brand`) |
| `packages/report` | 아기 리포트의 조각(탭, 지금, 달력, 하루, 한 주의 작은 그림, 아기 그림, 기본정보, 측정, 접종). 유저 웹앱·서비스 워커·MCP App이 같이 쓴다(서버 코드 없음) |
| `packages/ui` | shadcn/ui 컴포넌트와 테마 토큰(`theme.css`). MCP App·웹앱·포탈·Keycloak 로그인 테마가 같이 쓴다 |
| `packages/tsconfig` | 공통 `tsconfig` |
| `tools/brand` | 브랜드 이미지 생성 스크립트 |
| `docker-compose.yml` | 로컬 개발용 Postgres + Keycloak |

내부 패키지는 `tsc`로 `dist`에 빌드하고(`turbo run build`가 의존 순서대로), 개발 중(`tsx --conditions=development`)에는
빌드 없이 `src`를 바로 읽는다.

## 기능

MCP 도구 (모델이 쓰는 것):

| 도구 | 하는 일 |
|---|---|
| `show_baby_log` | 화면(MCP App) 열기. 화면을 여는 도구는 이것 하나다. `view`로 카드 하나를 고른다: `now`(기본) 지금, `day` 하루 기록(`date`), `trend` 추이(`days`, `type`), `weight`·`temperature`·`height`·`head` 측정, `baby` 아기, `diary` 일기(`date`), `community` 커뮤니티, `vaccines` 예방접종, `formula` 분유, `family` 가족 |
| `log_feeding` | 수유 기록: 분유·유축(ml) / 직수(좌·우·양쪽, 분). 분유는 등록한 제품(`formula`, 생략하면 마지막에 쓴 제품) |
| `log_diaper` | 기저귀 기록: 소변·대변·둘 다, 대변 색·상태 |
| `log_measurement` | 측정 기록: 몸무게(`weight_kg`), 체온(`temperature_c`), 키(`height_cm`), 머리둘레(`head_cm`). 함께 잰 것은 한 번에, 시각이 다른 여러 번은 `entries`로 한 번에. 지난번 값과의 차이를 함께 알려 줌. 예전 이름 `log_weight`도 받지만 모델에게는 보이지 않는다 |
| `manage_supplements` | 영양제(비타민D, 유산균 등)와 약(해열제, 처방약 등): 등록(`add`: 단위, 1회 양, 영양제는 그 양에 든 성분, 약은 `kind=medicine`)·수정·빼기, 먹인 기록(`log`) |
| `get_records` | 기간별 기록 조회(이른 시각부터, 말로 답함): `type`으로 한 종류만. `type=weight`·`temperature`·`height`·`head`는 그 측정의 변화도. 기간은 31일까지, 측정만 366일까지(기간 중 변화와 출생 때 값과의 차이를 함께 알려 줌) |
| `edit_record` | 기록 수정·삭제 (측정은 `weight_kg`·`temperature_c`·`height_cm`·`head_cm`, 영양제·약은 `supplement`·`dose`) |
| `manage_diary` | 일기: 어느 기록에도 속하지 않는 글(그날 있었던 일, "목욕했어" 같은 짧은 메모). 읽기(`list`, 기본: `date`·`days` 31일까지, 그 기간 기록의 메모도 함께), 쓰기(`write`: `text`, 날짜만 주면 그날의 일기, 시각을 주면 그때의 메모. `entries`로 여러 건), 수정(`update`, `at: null`이면 시각을 지움)·삭제(`remove`) |
| `manage_community` | 커뮤니티: 다른 가족과 나누는 글. 목록(`feed`, 기본: `mine`·`before`), 글 하나와 댓글(`read`), 글쓰기(`post`: `text`, 함께 나눌 하루 `share_day`나 일기 `share_diary`), 댓글·답글(`comment`: `id`, 답글이면 `comment`), 공감(`like`, `on: false`로 취소), 내 글·댓글 지우기(`remove`), 신고(`report`: `reason`), 닉네임 정하기(`nickname`). 사용자가 올려 달라고 할 때만 쓰고, 올리기 전에 무엇이 보이는지 확인받는다. 남의 글은 인용으로만 돌려준다 |
| `manage_vaccines` | 예방접종: 생일 기준 국가예방접종 일정(시기 지남·지금·30일 안)과 완료 현황(`schedule`), 접종 기록(`record`: 이름·차수, 펜탁심 같은 혼합백신은 각 백신 차수로 나눠 기록, 인플루엔자·선택 접종·기타 포함), 수정(`update`)·삭제(`remove`) |
| `manage_formula` | 분유 기준정보: 분유 목록 찾기(`catalog`), 제품 등록·수정·빼기(구매가격·용량·조유 기준 포함), 통 추가(통별 유통기한), 개봉·다 씀, 통 수정·삭제, 재고·임박 알림 |
| `manage_family` | 가족 만들기, 아기 추가, 기본정보 수정(이름·생일·성별·출생 몸무게와 키. 생일로 나이 계산: "생후 49일째 · 1개월 18일"), 초대 코드 발급, 코드로 참여, 나가기 |

어드민 MCP 서버(`apps/admin-mcp`)의 도구는 `manage_formula_catalog`(분유 목록 찾기·추가·수정·숨기기) 하나다.

`get_dashboard`는 화면 전용 도구(`visibility: ["app"]`)라 모델에게는 보이지 않는다.

도구는 둘로 나뉜다. 화면을 여는 도구는 `show_baby_log` 하나이고, 나머지는 화면 없이 말로 답한다(화면이 필요 없는 질문과 기록에 카드가 뜨지 않는다).

화면(MCP App)은 앱 모양이 아니라 요청한 것 하나만 담은 작은 카드다. 탭이나 고정된 바가 없고, 카드는 내용만큼의 높이로 대화에 놓인다. 웹 리포트와 같은 부분은 `packages/report`의 컴포넌트를 같이 쓴다.

| 카드 (`view`) | 내용 |
|---|---|
| 지금 (`now`) | 마지막 수유·기저귀 경과 시간 링과 오늘 누적(먹은 양, 소변·대변 횟수: 웹 홈의 지금 카드와 같은 두 줄), 기록 버튼(수유·기저귀·측정·영양제), 챙길 것(접종 시기, 분유 유통기한. 있을 때만), 오늘 기록으로 가는 줄 |
| 하루 기록 (`day`) | 합계, 수유 타임라인(웹과 같은 것: 하루 0~24시의 세로선에 수유한 시각마다 점, 옆에 시각·양·텀), 기록 목록(접어 둠: 펼쳐서 줄을 누르면 고치기·지우기). 날짜를 누르면 달력, `‹` `›`로 하루씩. 영양 섭취와 기록 추가도 줄을 눌러 펼침. 그날의 일기·메모로 가는 줄 |
| 일기 (`diary`) | 하루의 일기와 그날 기록의 메모를 시각 순으로. `‹` `›`로 하루씩. "일기 쓰기"와 쓴 글을 눌러 고치기·삭제(기록의 메모는 하루 기록에서 그 기록을 눌러 고침). 커뮤니티로 가는 줄 |
| 커뮤니티 (`community`) | 다른 가족의 글 다섯 건(닉네임, 글, 함께 나눈 하루 기록·일기, 공감·댓글 수)과 "글쓰기". 글을 누르면 그 글이 그 자리에 열려 공감, 댓글·답글(답글은 접혀 있음), 내 글 지우기, 신고 |
| 추이 (`trend`) | 7·14·30일의 하루 평균(기록한 날만, 오늘 제외)과 일별 그래프(수유·기저귀·영양제와 약) |
| 측정 (`weight` 등) | 그 측정의 변화 그래프와 기록, 새 값 적기 |
| 아기 (`baby`) | 측정별 마지막 값, 예방접종으로 가는 줄, 기본정보(이름·생일·성별·출생 몸무게와 키, 제자리에서 고침) |
| 예방접종 (`vaccines`) | 국가예방접종 일정과 맞은 접종 기록 |
| 분유 (`formula`) | 제품, 통 재고·유통기한, 제품 등록, 통 개봉 |
| 가족 (`family`) | 구성원, 아기 추가, 초대 |

- 카드의 줄을 누르면 이어지는 카드가 그 자리에 열리고 맨 위 `‹`로 돌아온다(지금 → 오늘 기록·예방접종·분유, 하루 기록 → 일기·추이, 일기 → 커뮤니티, 아기 → 측정·예방접종). 기록 목록은 이른 시각부터 나온다.
- 기록 입력과 수정·삭제 폼은 카드를 잠깐 대신한다(저장 버튼은 폼 맨 아래). 시각은 "−15분"·"−5분"·"지금"으로 키보드 없이 맞춘다. 저장하면 카드 아래에 알림 한 줄이 잠깐 뜨고 "되돌리기"로 방금 기록을 지운다.
- 화면은 대화 속에 남아 있으므로, 다시 보일 때 읽은 지 1분이 넘었으면 한 번 다시 읽는다(대화로 남긴 기록, 가족이 남긴 기록, 다시 연 대화의 옛 결과). 타이머로 읽지는 않는다.
- 체온이 38℃ 이상이면 경고색과 "38℃ 이상" 글자로 표시한다. 표시일 뿐 진단이 아니다.
- 측정 목록의 줄마다 최근 값의 작은 선이 있다. 몸무게·키 페이지는 출생 때 값에서 시작하는 선과 늘어난 양(지난번보다, 하루 평균, 출생 때보다)을,
  체온 페이지는 최근 3일의 선(눈금 고정, 38℃ 선, 약을 먹인 시각)과 그 사이 최고·최저를 보인다.

아기 정보는 두 곳에 나눠 저장한다. 바뀌지 않는 기본정보는 `babies`, 시간에 따라 재는 값은 종류별 `records`(시각·메모·기록한 사람이 함께 남음)다. 재는 종류와 단위·범위는 `packages/core/src/records.ts`의 `MEASURES`에 있다.
- 일기: 기록에 속하지 않는 글은 `diary_entries`에 둔다(아기, 날짜, 시각은 선택, 글 4,000자까지, 쓴 사람). 시각이 없으면 그날의 일기이고 그날 맨 앞에 나온다.
  가족 누구나 읽고 고친다. 쓴 사람을 남겨 둔다. 일기는 가족만 읽고, 커뮤니티에는 쓴 사람이 고른 글 한 건만 글에 붙여 나눈다(아래 "커뮤니티").
  기록의 메모(`records.memo`)는 그 기록에 대한 것만 적고 그대로 기록에 남는다. 화면에서는 기록 줄이 아니라 일기에서 그날 쓴 글과 함께 시각 순으로 읽는다(`packages/core/src/diary-day.ts`).
- 새 수유는 직전 수유를 기본값으로 연다(같은 종류·양·제품, 직수는 반대쪽). 영양제는 버튼 한 번으로 1회분이 기록되고, 오늘 이미 먹였으면 먹인 시각이 보이고 누르면 양을 묻는다. 약은 늘 양과 시각을 먼저 묻는다.
- 최근 추이: 7·14·30일의 하루 평균과 일별 막대(수유량, 기저귀 횟수), 영양제와 약을 먹인 날. 막대를 누르면 그날 값을 읽는다.
  하루 평균은 기록한 날만으로, 아직 끝나지 않은 오늘은 빼고 낸다(웹 리포트의 최근 7일과 같다). 수유의 큰 숫자는 막대와 같은 것(양이 있으면 ml, 없으면 횟수)이다.
- 예방접종: 국가예방접종 진행률, 챙길 접종(시기 지남·지금·30일 안)을 누르면 접종일·기관을 넣어 기록, 전체 일정, 인플루엔자·선택 접종.
  일정은 질병관리청 표준예방접종일정 기준이고(`packages/core/src/vaccines.ts`), 권장 개월 범위(예: 2개월이면 생후 2개월~3개월 전날)가 지나면 "시기 지남"으로 본다.
- 분유: 제품별 새 통 개수와 100ml당 비용, 사용 중인 통, 새 통 목록(유통기한, D-day)과 개봉, 통을 눌러 가격 수정·삭제. 임박·지남은 그 통의 D-day 표시로만 알린다(카드 위에 따로 모으지 않는다). 목록에서 고른 제품은 새 통 수·유통기한·가격만 묻는다.
- 화면에서 기록·수정하면 `updateModelContext`로 Claude에게 알려서, 이어지는 대화에서 같은 기록을 또 남기지 않게 한다.
- 호스트 테마(라이트/다크)·글꼴·안전 영역(safe area)을 따른다.

- 커뮤니티: 서비스를 쓰는 모든 가족이 읽는 글이다. 웹 앱(일기 탭의 "커뮤니티")과 Claude(`manage_community`, 커뮤니티 카드) 양쪽에서 쓰고 읽는다.
  글쓴이는 닉네임(2~12자, 처음 쓸 때 정함)으로만 보이고, 계정 이름·이메일·아기 이름은 다른 가족에게 보이지 않는다.
  글에는 기록 하나를 붙여 나눌 수 있다: 하루 기록(수유 시각·종류·양과 기저귀 횟수, 아기 이름·날짜 대신 "생후 61일째" 같은 나이만. 메모·분유 제품·비용은 넣지 않는다)이나 일기 한 건(글만).
  나눈 기록은 올릴 때의 모습으로 글에 굳는다(`community_posts.shared`): 나중에 기록을 고치거나 지워도 글은 그대로이고, 글을 지우면 함께 지워진다.
  댓글은 두 층이다(맨 위 댓글과 그 아래 접힌 답글. 답글의 답글은 같은 묶음에 `@닉네임`으로 이어진다). 글과 댓글에 공감(한 사람 한 번)을 누른다.
  쓴 사람은 자기 글·댓글을 지우고, 다른 사람은 신고한다(광고·도배, 욕설·비방, 개인정보 노출, 기타). 신고한 글은 신고한 사람에게 더 보이지 않고, 운영자가 어드민 포탈에서 가리면 쓴 사람에게만 "가려짐"으로 보인다.
  하루에 글 20건, 댓글 200건까지 쓴다. 표와 로직은 `packages/core/src/community.ts`(화면이 같이 쓰는 타입·문구는 `community-post.ts`).
- 계정 1개는 가족 1개에 속한다. 초대 코드(8자, 7일, 1회용)로 배우자·조부모가 합류해 같은 기록을 본다.
  웹의 `/app/family`나 `manage_family(invite)`로 만들고, 링크 `/join/<코드>`를 열어 로그인한 뒤 "참여하기"를 누르면 합류한다(여는 것만으로는 참여하지 않는다).
  웹에서 참여할 때 자기 가족이 혼자이고 기록·일기·접종·분유·영양제가 하나도 없으면 그 가족을 지우고 옮긴다. 하나라도 있으면 먼저 나가야 한다.
- 개인 액세스 토큰(PAT): 로그인 창을 쓰기 어려운 프로그램(Claude Code, 스크립트)용. 웹의 `/app/tokens`에서 이름과 기간(30일·90일·1년)을 정해 만들고,
  `Authorization: Bearer blp_…`로 서비스 MCP에 보낸다. 만든 사람과 같은 권한이고, 한 사람이 10개까지 쓴다. 토큰은 만들 때 한 번만 보이며 DB에는 SHA-256 해시만 둔다.
  서비스 MCP는 토큰을 받을 때 계정이 정지되지 않았는지 Keycloak에 묻고(정상이면 1분 기억, Keycloak이 안 되면 마지막 확인부터 1시간까지 허용), 정지된 계정이면 401을 준다.
  어드민 MCP는 이 토큰을 받지 않는다.
- 시각은 가족 시간대(기본 `Asia/Seoul`) 기준. `at`은 `HH:MM` 또는 ISO 8601.
- 분유는 가족 단위 기준정보다. 재고 = 아직 안 뜯은 통 수. 수유량으로 재고를 깎지는 않는다.
- 분유 목록(글로벌 기준정보): 국내 판매 분유를 운영자가 모아 둔 `formula_catalog` 테이블(판매 단위 1행: 제품라인×단계×형태×용량).
  가족 데이터가 아니다. `market`은 `kr`(국내 정식 유통)/`import`(해외 직구·병행수입판, 이름에 "(독일판)" 등). `serving_basis`는 조유 기준의
  ml가 물 양(`water`, 유럽판 "4.6g + 물 30ml")인지 완성량(`finished`, 국내판 "1스푼으로 40ml")인지. `notes`는 조사 메모.
  - 관리는 채팅에서 어드민 MCP로 한다: Claude에 어드민 MCP를 커넥터로 따로 연결하고 `admin` 역할 계정으로 로그인하면
    `manage_formula_catalog`를 쓸 수 있다(search/get/save/unlist/relist, save 는 code 기준 추가·부분 수정을 최대 50개 한꺼번에,
    하나라도 틀리면 저장하지 않음). 역할 회수는 토큰이 만료돼야 반영된다.
  - `packages/core/data/formula_catalog.csv`는 첫 데이터(시드)다. 서버가 시작할 때 테이블에 없는 code 만 넣고 있는 행은 건드리지 않는다
    (채팅에서 고친 값이 배포로 덮이지 않는다). CSV를 고치면 `npm run check`로 검증한다(CI도 돌린다).
  - 가족은 `manage_formula(catalog)`로 찾고 `add_product`에 `catalog`(code)를 주면 이름·용량·조유 기준(물/완성량)·개봉 후 사용
    일수를 가족 제품에 복사하고 `formula_products.catalog_id`로 연결한다(복사라서 목록을 고쳐도 지난 비용은 그대로).
    기록 화면의 분유 등록도 목록 검색부터 시작한다.
  - 영양정보: 조유한 분유 100ml당 열량(`kcal_per_100ml`)과 영양성분(`nutrients` jsonb, 이름·단위는 `packages/core/src/nutrition.ts`의
    `NUTRIENTS`). 제품 표시값만 넣는다. 저장할 때 단위(항목별 최댓값)와 열량이 탄수화물·단백질·지방에서 계산한 값과 맞는지 검사한다.
    CSV에서는 `protein_g=1.4;fat_g=3.5`처럼 한 칸에 쓴다. 이미 있는 행도 영양성분이 한 번도 채워지지 않았으면(null) 시작할 때 CSV 값으로 채운다.
- 분유 영양: 하루 분유 수유량 × 제품 100ml당 값으로 열량·영양소를 계산해 웹 리포트의 날짜 카드, `get_records`·`show_baby_log`와 그 화면에 보인다.
  목록 제품과 연결된(`catalog_id`) 분유만 계산하고, 비용과 달리 목록 값을 그때그때 읽어서 목록을 고치면 지난 날도 바로잡힌다.
  모유(직수·유축)와 영양정보 없는 분유는 추정하지 않고 빠진 수유로 알린다. 비교 기준은 2025 한국인 영양소 섭취기준의 영아 값(`REFERENCES`)이고,
  확인된 항목(열량·단백질·칼슘·철·아연·비타민 D)만 비교한다. 나머지는 섭취량만 보인다. 만 12개월부터는 비교하지 않는다.
  화면은 숫자만 보인다: 열량, 탄수화물·단백질·지방의 하루 합(기간이면 하루 평균), 칼슘·철·아연·비타민 D·유산균과 상한을 넘은 영양소.
  기준 대비 비율, 출처, 나머지 영양소는 `get_records` 결과로 대화에서 답한다.
- 영양제: 가족이 쓰는 제품을 `supplements`에 등록한다(단위 `unit`, 라벨의 1회 섭취량 `serving`, 그 양에 든 성분 `nutrients`).
  먹일 때마다 `type='supplement'` 기록에 양(`dose`)을 남긴다. 성분은 라벨 값만 받고 단위가 틀린 값(예: 비타민D 400IU를 400µg으로)은 거절한다.
  하루 영양은 분유와 합쳐 계산하고, 어디서 왔는지(`분유 3µg + 영양제 10µg`)도 `get_records`로 알려 준다. 성분을 모르는 영양제는 계산에서 빠졌다고 알린다.
  열량은 분유만 센다. 목록에서 뺀 영양제도 지난 기록과 계산은 남는다.
- 약: 영양제와 같은 표에 `kind='medicine'`으로 등록한다(이름·단위·1회 양만, 성분 없음). 먹인 기록도 `type='supplement'`이고 화면에는 "약"으로 나온다.
  영양 계산에 넣지 않는다. 먹인 사실(이름·양·시각)만 남기며, 어떤 약을 얼마나·몇 시간마다 먹일지는 안내하지 않는다.
- 여러 건 한 번에: `log_feeding`·`log_diaper`·`log_measurement`·`manage_supplements log`는 `entries`(60건까지)를 받는다. 항목마다 시각과 달라지는 값만 넣고 나머지는 바깥 인자를 쓴다.
  하나라도 틀리면 아무것도 기록하지 않는다. 같은 시각(분)에 같은 종류의 기록이 이미 있으면 막지 않고 중복일 수 있다고 알린다.
- 화면이 없는 도구(기록·수정·영양제·가족)의 결과는 안내 문장을 `structuredContent.text`에도 넣는다(구조화된 결과만 모델에 넘기는 프로그램이 있다).
- 분유 비용: 제품에 용량(g)·조유 기준(분유 g당 물 ml)이 있고 가격을 알면 분유 수유마다
  `수유량 × 분유g ÷ 물ml ÷ 용량 × 가격`(원, 반올림)을 계산해 기록(`records.formula_cost_won`)에 남긴다.
  가격은 통마다 둔다(`formula_cans.price_won`). 수유 날 쓰던 통의 가격을 쓰고, 통에 가격이 없으면 제품의 기본 가격을 쓴다.
  묶음 총액 나누기 같은 해석은 도구가 아니라 에이전트가 한다(도구 인자는 1통 가격 `price` 하나).
  기록 당시 가격 기준이라 가격을 바꿔도 지난 기록은 그대로이고, 비용이 비어 있던 기록만 새 가격으로 채운다.
  수유량이나 제품을 고치면 그 기록은 현재 가격으로 다시 계산한다. 웹 리포트에도 분유 비용이 나온다.
  새 통을 개봉하면(지정하지 않으면 유통기한이 가장 이른 통) 그 제품의 쓰던 통은 다 쓴 것으로 처리한다.
  사용 기한은 미개봉이면 유통기한, 개봉했으면 유통기한과 개봉일+개봉 후 사용 일수(기본 28일) 중 이른 날.
  알림: 유통기한·사용 기한 지남, 미개봉 통 유통기한 30일 이내, 개봉한 통 사용 기한 3일 이내, 새 통 없음.

태블릿과 PC에서는 웹 앱(`/app`) 화면 전체를 키워 그린다(768px부터 1.25배, 넓을수록 1.5배까지). 세로로 든 태블릿은 한 열, 1024px부터 두 열이고, 홈 탭은 스크롤 없이 화면 높이를 채운다(`DESIGN.md`의 "넓은 화면의 웹 앱").

유저 웹앱은 설치할 수 있는 앱(PWA)이다:

- 서비스 워커(`apps/web/sw/sw.tsx`)가 가족의 전체 기록(`/app/snapshot.json`)을 기기에 저장해 두고, 리포트(`/app`의 모든 달·날짜)를
  서버와 같은 컴포넌트(`SnapshotReport`)로 기기에서 그린다. 화면은 저장된 기록으로 바로 뜨고, 탭과 달력을 넘길 때는 서버에 기록을 묻지 않으며, 연결이 없어도 열린다.
- 기록을 새로 가져오는 때: 앱이 화면에 보이게 될 때(열 때, 다른 앱에서 돌아올 때, 연결이 돌아올 때) 저장된 기록이 1분 넘게 지났으면 한 번,
  화면을 당겨 새로고침할 때(마우스 환경은 새로고침 버튼), 로그인 직후, 기기에 저장된 기록이 없을 때. 타이머로는 읽지 않는다(열어 둔 화면이 서버를 주기적으로 부르지 않는다).
  모두 주소의 `sync=1`(또는 저장된 기록 없음)로 처리하고, 새 기록은 보던 화면에서 제자리로 바뀐다(`apps/web/client/app/actions.ts`의 `revalidate()`).
- 아기 이름 아래에 마지막 동기화 시각을 보여 준다. 다시 읽는 동안은 "새 기록 확인 중…", 읽지 못했으면(연결 없음, 서버 오류) 저장된 기록을 그대로 두고
  "연결 안 됨 · N분 전 동기화"를 눈에 띄게 적는다. 로그인이 끝났을 때도 화면을 로그인으로 넘기지 않고 그 줄에 적으며, 당겨서 새로고침하면 다시 로그인한다.
- 로그아웃하면 기기의 기록을 지운다.
- 화면·스크립트·CSS가 바뀌면 `/sw.js` 내용이 바뀌어 브라우저가 새 버전을 받는다(파일 주소에 빌드 해시 `?v=`). `Snapshot` 구조를 바꾸면
  `SNAPSHOT_SCHEMA`를 올린다.
- 서비스 워커가 없는 첫 화면과 지원하지 않는 브라우저에서는 서버가 같은 화면을 그린다.

## 화면 디자인

간격·모서리·글자 크기·위계·반응형 기준과 시각 검사 절차는 [DESIGN.md](DESIGN.md)에 있다. 여기에는 구현 방식만 적는다.

모든 화면이 shadcn/ui 컴포넌트를 쓰고, 브랜드 색은 코랄(Rausch `#ff385c`, 채운 버튼은 흰 글자 대비 4.5:1을 위해 한 단계 짙은
`#de1d4b` / 다크 `#e61e4d`)과 따뜻한 무채색(`#222`·`#6a6a6a`·`#f7f7f7`)이다. 테마 토큰(라이트/다크)은
`packages/ui/src/theme.css` 하나에 있다. 차트 계열은 코랄·파랑·청록 순서.

| 화면 | 구현 | 스타일 빌드 |
|---|---|---|
| MCP App (`apps/mcp/ui`) | React + shadcn 컴포넌트(`packages/ui`)와 리포트 조각(`packages/report`), Radix | Vite + `@tailwindcss/vite`, 단일 HTML |
| 유저 웹앱·어드민 포탈 (`apps/web`, `apps/admin`) | 같은 컴포넌트와 `packages/web-kit`의 페이지 틀을 서버에서 `renderToStaticMarkup`으로 그린다(클라이언트 React 없음, CSP `script-src 'self'`) | 앱마다 `build`가 `src/site.css` → `dist/site.css` |
| Keycloak 로그인 (`apps/keycloak/theme/baby-log/login`) | FreeMarker 템플릿(부모 테마 `base`), 클래스는 `apps/keycloak/src/login.css` | `npm run build:kc-css` → 테마의 `resources/css/login.<해시>.css`와 `theme.properties`(커밋한다. 파일 이름이 바뀌어야 브라우저가 새 CSS를 받는다) |

브랜드(베이비로그) 이미지는 `tools/brand/source.png`에서 `npm run brand`(`tools/brand/src/make-assets.ts`, sharp)로 만든다. 결과는
`packages/web-kit/public/brand`(포털 로고·헤더 모노그램, MCP 서버/커넥터·앱 아이콘은 코랄 바탕 흰 모노그램, 파비콘은 작은 크기에서도 읽히는 단순한 "b"(`favicon.svg`·`favicon.ico`)), Keycloak 테마 `resources/img`, `apps/mcp/ui/src/mark.png`(MCP App)에 커밋한다.

shadcn 컴포넌트는 레지스트리 없이 `packages/ui/src/components`에 직접 둔다. 다크 모드: MCP App은 호스트(Claude)의 `data-theme`,
유저 웹앱·어드민 포탈은 머리글의 달/해 버튼으로 고른 값(쿠키 `theme`, 서버가 `<html data-theme>`로 렌더링해 깜빡임 없음), 고르지 않았으면
`prefers-color-scheme`을 따른다. Keycloak 로그인은 기기 설정을 따른다. 테마 CSS를 바꾸면 `npm run build:kc-css`로 로그인 테마 CSS도 다시 만들어
커밋한다(CI가 확인한다). 로그인 테마는 kc-sync가 렐름 `loginTheme`으로 지정하고, 계정 콘솔은 기본 테마를 쓴다.

## 로컬 개발

```bash
docker compose up -d                 # Postgres :5432, Keycloak :8180 (admin/admin)
npm install                          # 루트에서 한 번 (모든 워크스페이스)
for a in mcp web admin admin-mcp; do cp apps/$a/.env.example apps/$a/.env; done
npm run build                        # 패키지·MCP App 화면 번들·CSS 빌드 (turbo)
npm run dev                          # 서비스 MCP :3000, 어드민 MCP :3001, 유저 웹앱 :3002, 어드민 포탈 :3003
npm run typecheck                    # 전체 타입 검사 (npm run check 는 분유 목록 CSV 검증 포함)

npm run smoke -w @babylog/mcp        # 회원가입 → 동의 → 토큰 → 도구 호출까지 전체 흐름 점검 (Playwright)
npm run smoke:ui -w @babylog/mcp     # 390px 화면에서 MCP App 카드(시작·지금·하루 기록·일기·커뮤니티·아기·분유·가족, view별로 열리는 카드)와 Claude 컨텍스트 전달 점검
npm run smoke -w @babylog/web        # 웹 가입 → 리포트·일기 → 커뮤니티(두 회원: 글·댓글·공감·신고) → admin 역할 부여 → 어드민 포탈에 사용자 데이터가 없는지, 계정 관리, 신고된 글 가리기 점검
```

`smoke:ui`는 `apps/mcp/scripts/ui-harness/`의 최소 MCP Apps 호스트로 화면을 띄운다. `SHOTS=<절대 경로>`를 주면 화면을 저장한다(웹 스모크도 같다. `DESIGN.md`의 시각 검사에 쓴다).
GitHub Actions(`.github/workflows/ci.yml`)는 `dev`·`main` 푸시와 PR마다 `turbo run typecheck build check:catalog`를 돌리고, 커밋된 로그인 테마 CSS가 소스와 같은지 확인한다. 스모크 테스트는 로컬 스택이 필요해 CI에 넣지 않았다.

유저 웹앱은 http://localhost:3002, 어드민 포탈은 http://localhost:3003 에서 열린다.

## 배포 (Railway, 프로젝트 `baby-log`)

`main` 브랜치만 `production` 환경에 배포한다. 배포는 Railway의 GitHub 자동 배포가 한다(GitHub Actions는 검사만 한다):
`main`에 머지되면 Railway가 바뀐 경로(서비스별 watch patterns)에 해당하는 서비스만 빌드·배포하고, 서비스마다 "Wait for CI"를 켜 두어
그 커밋의 CI 워크플로가 통과해야 배포를 시작한다(실패하면 배포하지 않는다). 그래서 CI 워크플로는 `main` 푸시에도 돌아야 한다.

Railway 서비스 6개(앱 DB는 Supabase). 네 앱은 리포 루트를 빌드 컨텍스트로 쓰고(Root Directory `/`), Dockerfile에서 `turbo prune`으로 자기 앱과
쓰는 패키지만 남겨 빌드한다. Dockerfile 경로(`apps/<앱>/Dockerfile`)를 서비스마다 지정한다.

| 서비스 | 소스 | 필수 변수 |
|---|---|---|
| `Postgres-Keycloak` | Railway Postgres(Keycloak 전용) | – |
| `keycloak` | Root Directory `apps/keycloak` | `KC_DB_URL`, `KC_DB_USERNAME`, `KC_DB_PASSWORD`, `KC_HOSTNAME`(공개 URL), `KC_HTTP_PORT=8080`, `KC_BOOTSTRAP_ADMIN_USERNAME`, `KC_BOOTSTRAP_ADMIN_PASSWORD`, `MCP_RESOURCE_URL`(= 서비스 MCP URL + `/mcp`), `OPERATOR_MCP_RESOURCE_URL`(= 어드민 MCP URL + `/mcp`), `PORTAL_URL`(= 유저 웹앱 URL)·`PORTAL_CLIENT_SECRET`, `ADMIN_URL`(= 어드민 포탈 URL)·`ADMIN_CLIENT_SECRET`, `MCP_CLIENT_SECRET` |
| `mcp` | `apps/mcp/Dockerfile` | `DATABASE_URL`, `PUBLIC_URL`, `OIDC_ISSUER`(= Keycloak 공개 URL + `/realms/baby-log`), `WEB_URL`(유저 웹앱 URL), `MCP_CLIENT_SECRET`(keycloak과 같은 값. 없으면 개인 액세스 토큰을 받지 않는다) |
| `web` | `apps/web/Dockerfile` | `DATABASE_URL`, `PUBLIC_URL`, `OIDC_ISSUER`, `MCP_URL`(= 서비스 MCP URL + `/mcp`), `PORTAL_CLIENT_SECRET`(keycloak과 같은 값), `SESSION_SECRET`(32자 이상) |
| `admin` | `apps/admin/Dockerfile` | `DATABASE_URL`, `DATABASE_ROLE=babylog_operator`, `PUBLIC_URL`, `OIDC_ISSUER`, `ADMIN_CLIENT_SECRET`(keycloak과 같은 값), `SESSION_SECRET`(32자 이상, web과 다른 값) |
| `admin-mcp` | `apps/admin-mcp/Dockerfile` | `DATABASE_URL`, `PUBLIC_URL`, `OIDC_ISSUER` |

앱 DB는 Supabase 프로젝트 `baby-log`(직접 연결 `db.<ref>.supabase.co:5432`, `?sslmode=require`)다. 직접 연결 주소는 IPv6뿐이라
네 앱 서비스는 Railway의 IPv6 송신(ipv6EgressEnabled)을 켜 둔다. `mcp`·`web`·`admin-mcp`는 테이블 소유 역할 `babylog_app`으로,
`admin`은 로그인 역할 `babylog_operator`로 접속한다(`DATABASE_ROLE=babylog_operator`도 그대로 둔다). Supabase API 역할(`anon`·`authenticated`)에는
public 스키마 권한을 주지 않는다(마이그레이션 11이 회수). `admin`·`admin-mcp`는 앱 슬립을 켜 두고, DB 연결은 5분 놀면 닫는다(`idle_timeout`).
Keycloak은 한 인스턴스라 로컬 캐시(`KC_CACHE=local`)와 작은 힙(`JAVA_OPTS_KC_HEAP`, `apps/keycloak/Dockerfile`)으로 돈다.

선택: `web`의 `CONTACT_EMAIL`(개인정보 처리방침에 표시), `admin`의 `ADMIN_LOGS_URL`(서버 로그 링크).

운영자 지정: 어드민 포탈 → 계정 관리 → 해당 계정 → "운영자 지정". 첫 운영자는 Keycloak 관리 콘솔에서 준다
(렐름 `baby-log` → Users → 해당 사용자 → Role mapping → `admin`). 역할은 다시 로그인해야 반영되고, 회수는 세션·토큰 만료(최대 12시간) 뒤에 반영된다.

렐름 JSON은 **처음 부팅할 때만** 임포트된다. 그 뒤의 렐름 변경(설정·로그인 테마, 사용자 프로필, 클라이언트 스코프, 동적 등록 정책,
`admin` 역할과 토큰의 역할 클레임, MCP 서버별 audience, 유저 웹앱·어드민 포탈 클라이언트)은 `apps/keycloak/src/sync.ts`에 적고, Keycloak이 뜰 때마다 kc-sync가 적용한다. kc-sync는
`KC_SYNC_CLIENT_ID`/`KC_SYNC_CLIENT_SECRET`(master 렐름 서비스 계정)이 있으면 그것으로, 없으면 부트스트랩 관리자 계정으로
로그인한다. 유저 웹앱 클라이언트는 `PORTAL_URL`·`PORTAL_CLIENT_SECRET`, 어드민 포탈 클라이언트는 `ADMIN_URL`·`ADMIN_CLIENT_SECRET`, 서비스 MCP 클라이언트(`baby-log-mcp`, 서비스 계정에 `view-users`만)는 `MCP_CLIENT_SECRET`이 있을 때만 만든다.

## 운영 관측과 데이터 접근

- 도구 호출마다 `tool_calls`에 시각·사용자 id·도구·결과(`ok`/`user_error`/`rejected`/`server_error`)·오류 코드·소요 시간·클라이언트만
  남긴다. 인자, 결과, 오류 메시지는 남기지 않는다. 90일 지나면 지운다.
- 어드민 포탈의 관측 화면은 DB 역할 `babylog_operator`로만 조회한다(접속 자체가 이 역할이고, 조회마다 `asOperator()`를 거친다).
  이 역할은 `tool_calls`와 집계 뷰(`operator_users`, `operator_daily`, `operator_totals`)만 읽을 수 있고, 기록·아기·가족·사용자 테이블은
  DB가 거부한다. 관측 화면에서 사용자 id는 앞 8자리만 보이고, 이름·이메일은 표시하지 않는다.
- 계정 관리(`/accounts`)는 우리 DB가 아니라 Keycloak 관리 API로 한다: 이메일·가입일·상태 조회, 정지/해제, 운영자 지정/해제.
  포탈 클라이언트의 서비스 계정에는 `view-users`·`query-users`·`manage-users`와, 연결 프로그램 목록을 바꾸는 데 필요한 `manage-realm`만 준다. 누가 어떤 계정에 무엇을 했는지는 id만 서버 로그에 남긴다.
  계정을 지우는 기능은 없다(정지만 한다). 운영자도 아기·가족·기록은 볼 수 없다.
- 커뮤니티 신고(`/community`)는 회원이 신고한 글·댓글만 보인다(뷰 `operator_community_reports`: 닉네임, 글, 글에 붙여 나눈 기록, 신고 수와 까닭. 계정 id는 없다).
  커뮤니티의 글은 쓴 사람이 모든 가족에게 내보인 것이고, 그중에서도 신고된 것만 운영자가 읽는다. 신고되지 않은 글과 댓글, 누가 신고했는지, 닉네임 뒤의 계정은 볼 수 없다.
  운영자가 바꿀 수 있는 것은 글·댓글의 `hidden_at` 하나다(가리기·다시 보이기. `babylog_operator`에 이 열의 `update`만 준다). 글을 지우거나 고치지 못한다. 누가 무엇을 가렸는지는 id만 서버 로그에 남긴다.
- 연결 프로그램(`/programs`)은 Keycloak에 스스로 등록할 수 있는 MCP 프로그램의 주소 목록(동적 등록의 `Trusted Hosts` 정책)이다.
  kc-sync는 기본 주소만 채워 넣고 포탈에서 추가한 주소는 그대로 둔다. `manage-realm`은 이 목록에만 쓴다.

## Claude에 연결

Claude → 설정 → 커넥터 → **커스텀 커넥터 추가** → URL에 `https://<mcp 도메인>/mcp`.
연결하면 Keycloak 로그인/회원가입 화면이 뜨고, 동의 후 바로 쓸 수 있다.

다른 MCP 프로그램도 같은 주소로 연결한다. Keycloak에 스스로 등록할 수 있는 것은 허용한 주소로 돌아오는 프로그램뿐이다
(기본: Claude, 로컬). 새 프로그램(예: Muse `agent.meta.ai`)은 어드민 포탈 → 연결 프로그램에서 추가하며, 배포 없이 바로 적용된다.

운영자는 같은 방법으로 `https://<admin-mcp 도메인>/mcp`를 커넥터로 하나 더 추가하고 `admin` 역할 계정으로 로그인한다.
