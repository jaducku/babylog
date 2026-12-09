# babylog MCP 서버

수유·기저귀·수면·성장·병원 기록을 가족이 함께 남기는 원격 MCP 서버.
화면은 없고, Claude 앱 같은 에이전트에 커넥터로 붙여서 말로 기록하고 묻는다.

> "방금 분유 120 먹였어" → `log_feeding`
> "왼쪽부터 먹이기 시작" … "끝" → `breastfeeding_timer`
> "마지막으로 똥 싼 게 언제야?" → `get_status`
> "이번 주 하루 평균 몇 ml 먹었어?" → `get_daily_summary`

## 도구

| 분류 | 도구 | 하는 일 |
|---|---|---|
| 조회 | `get_status` | 마지막 수유·소변·대변·잠, 진행 중 타이머, 깨어 있은 시간, 다음 수유 예정, 오늘 합계 |
| | `list_records` | 날짜/기간/종류별 기록 (수정·삭제용 id 포함) |
| | `get_daily_summary` | 날짜별 수유 횟수·양, 모유 시간, 기저귀, 총 수면·가장 긴 잠 |
| | `get_growth` | 몸무게·키·머리둘레, 증가량, WHO 체중 백분위 구간 |
| | `get_vaccination_schedule` | 국가예방접종 일정 대비 접종 현황, 병원 다음 예약 |
| 기록 | `log_feeding` | 분유·유축·이유식 양, 모유 좌우 시간 |
| | `breastfeeding_timer` | 모유 수유 진행 중 타이머 (시작·전환·멈춤·끝) |
| | `log_diaper` | 소변·대변, 대변 색·상태 (주의 색은 경고) |
| | `sleep_timer` / `log_sleep` | 잠 타이머, 또는 잠든·깬 시각으로 기록 |
| | `log_growth` | 몸무게·키·머리둘레 |
| | `log_hospital_visit` | 진료·예방접종·검진, 다음 예약 |
| 수정 | `update_record` / `delete_record` | 기록 고치기·지우기 |
| 가족 | `get_family`, `update_baby`, `add_baby` | 가족·아기 정보, 수유 간격 설정 |
| | `invite_member` / `remove_member` | 가족 초대(전용 커넥터 URL 발급)·내보내기 (관리자만) |

시각은 `"14:30"`, `"2026-12-09 14:30"`, ISO 8601, 또는 `minutes_ago` 로 받는다. 모두 가족 시간대(기본 `Asia/Seoul`) 기준.

## 가족 공유와 인증

가족 구성원마다 **전용 커넥터 URL** 이 하나씩 있다: `https://<서버>/mcp/<비밀 토큰>`.

- 처음 가족을 만든 사람이 관리자(owner). `invite_member` 로 "아빠", "할머니" 등을 초대하면 그 사람의 URL 이 나온다.
- 권한: `owner` 가족 관리 / `editor` 기록 가능 / `viewer` 보기만
- 모든 기록에 누가 남겼는지 남는다. `remove_member` 로 빼면 그 URL 은 바로 막히고, 남긴 기록의 작성자 표시는 유지된다.
- DB 에는 토큰의 SHA-256 해시만 저장한다. URL 은 비밀번호처럼 다룬다.
- `Authorization: Bearer <토큰>` 헤더도 받는다 (헤더를 넣을 수 있는 클라이언트용).

## 실행

```bash
npm install
npm run dev          # Supabase 설정이 없으면 메모리 저장소 + 체험용 가족으로 뜬다 (URL 이 로그에 찍힘)
npm test             # MCP 클라이언트로 붙어서 15개 시나리오 확인
```

### Supabase 연결

1. Supabase SQL Editor 에서 [`../supabase/schema.sql`](../supabase/schema.sql) 실행
2. `.env.example` 을 참고해 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_BASE_URL` 설정
3. 가족 만들기 — 관리자 커넥터 URL 이 출력된다
   ```bash
   npm run create-family -- --baby 하린 --birth 2026-11-16 --sex girl --me 엄마 --feed-interval 180
   ```

서버만 service role 키로 DB 에 접근한다. 모든 테이블에 RLS 를 켜고 정책을 두지 않았으므로 anon 키로는 아무것도 읽을 수 없다.
대신 서버 코드가 모든 쿼리를 `family_id` 로 좁힌다 (`src/store/supabase.ts`).

### 배포

Claude 앱에 붙이려면 **인터넷에서 HTTPS 로 접근 가능한 주소**가 필요하다. 상태 없는(stateless) Streamable HTTP 서버라
어느 Node 호스팅에서나 돈다. `Dockerfile` 이 있으니 Fly.io, Render, Railway, Cloud Run 등에 그대로 올리면 된다.

### Claude 앱에 연결

Claude 앱(또는 claude.ai) → 설정 → 커넥터 → 커스텀 커넥터 추가 → 내 커넥터 URL 붙여넣기.

## 구조

```
src/
  index.ts            서버 시작 (PORT, PUBLIC_BASE_URL, Supabase 환경 변수)
  server.ts           Express + Streamable HTTP, 토큰 → 가족 구성원
  tools.ts            MCP 도구 정의
  domain/
    service.ts        상태·통계·성장·접종 계산, 표시 문구
    time.ts           시간대, 시각 해석("14:30", "20분 전"), 경과 시간
    types.ts          도메인 타입 (schema.sql 과 1:1)
    vaccines.ts, who.ts
  store/
    supabase.ts       Supabase 저장소
    memory.ts         메모리 저장소 (테스트·체험용)
  cli/create-family.ts
test/e2e.test.ts      실제 MCP 클라이언트로 HTTP 왕복 테스트
```

## 한계

- MCP 서버는 먼저 말을 걸 수 없어서 "수유 시간이에요" 같은 푸시 알림은 보내지 못한다.
  `get_status` 의 `next_feeding` 으로 물어보면 알려준다.
- 커넥터 URL 방식은 가족끼리 쓰기엔 충분하지만, 여러 가족이 쓰는 서비스로 키우려면 OAuth 로그인으로 바꾸는 게 맞다.
