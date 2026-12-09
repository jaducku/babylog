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

## 내 PC에서 실행·테스트

Node.js 22 이상이 필요하다.

### 1. 메모리 저장소로 바로 띄우기

```bash
cd mcp
npm install
npm run dev
```

Supabase 설정이 없으면 메모리 저장소로 뜨고, 체험용 가족(하린)과 커넥터 URL 을 로그에 찍는다.
서버를 끄면 기록이 사라진다.

```
체험용 커넥터 URL: http://localhost:8787/mcp/xxxxxxxx
```

### 2. 붙여서 써 보기

- **MCP Inspector** (도구를 하나씩 눌러 보기): `npx @modelcontextprotocol/inspector` → Transport 를 *Streamable HTTP* 로, URL 에 위 커넥터 URL
- **Claude Code**: `claude mcp add --transport http babylog <커넥터 URL>`
- **Claude Desktop**: 설정의 "커넥터" 는 Anthropic 서버를 거쳐 접속하므로 `localhost` 에 닿지 않는다.
  대신 `claude_desktop_config.json` 에 로컬 브리지로 넣는다.
  ```json
  { "mcpServers": { "babylog": { "command": "npx", "args": ["-y", "mcp-remote", "<커넥터 URL>"] } } }
  ```
- `npm test` — 실제 MCP 클라이언트로 붙어서 15개 시나리오를 확인한다.

### 3. Supabase 연결

1. supabase.com 에서 프로젝트를 만든다 (리전: Northeast Asia (Seoul))
2. SQL Editor 에서 [`../supabase/schema.sql`](../supabase/schema.sql) 전체를 실행
3. `mcp/.env` 를 만든다 (`.env.example` 참고, git 에 올라가지 않는다)
   ```
   SUPABASE_URL=https://<프로젝트>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<Project Settings → API Keys 의 service_role 또는 secret 키>
   ```
4. 가족 만들기 — 관리자 커넥터 URL 이 출력된다 (한 번만 보이니 저장)
   ```bash
   npm run create-family -- --baby 하린 --birth 2026-11-16 --sex girl --me 엄마 --feed-interval 180
   ```
5. `npm run dev` — 로그에 `저장소: supabase` 가 보이면 연결된 것. Supabase Table Editor 의 `records` 에서 기록을 확인할 수 있다.

서버만 service role 키로 DB 에 접근한다. 모든 테이블에 RLS 를 켜고 정책을 두지 않았으므로 anon 키로는 아무것도 읽을 수 없다.
대신 서버 코드가 모든 쿼리를 `family_id` 로 좁힌다 (`src/store/supabase.ts`).

### 4. 휴대폰 Claude 앱에서 써 보기 (임시)

휴대폰 앱의 커넥터는 인터넷 주소가 필요하다. 배포 전에는 터널로 PC 를 잠깐 공개할 수 있다.

```bash
cloudflared tunnel --url http://localhost:8787   # 계정 없이 https://xxxx.trycloudflare.com 주소가 나온다
```

커넥터 URL 의 `http://localhost:8787` 부분을 그 주소로 바꿔 붙여 넣으면 된다 (토큰은 그대로).
PC 와 터널이 켜져 있는 동안만 동작하고, 터널을 다시 켜면 주소가 바뀐다.
`invite_member` 가 만드는 URL 도 터널 주소로 나오게 하려면 `.env` 에 `PUBLIC_BASE_URL=https://xxxx.trycloudflare.com` 를 넣고 서버를 다시 켠다.

## 엄브렐(Umbrel)에 배포 + Cloudflare Tunnel

집에 있는 엄브렐에서 서버를 돌리고, Cloudflare Tunnel 로 `https://babylog.<내 도메인>` 주소를 붙인다.
공유기 포트를 열 필요가 없다. 필요한 것: Supabase 프로젝트(위 3번), Cloudflare 계정과 Cloudflare 에 연결된 도메인.

### 1. 서버 띄우기 (SSH)

```bash
ssh umbrel@umbrel.local            # 비밀번호는 엄브렐 대시보드 비밀번호
git clone -b claude/tender-hawking-e8blgc https://github.com/jaducku/babylog.git   # main 에 합친 뒤에는 -b 생략. 비공개 저장소면 GitHub 토큰으로 로그인
cd babylog/mcp
cp .env.example .env && nano .env  # SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PUBLIC_BASE_URL=https://babylog.<내 도메인>
docker compose up -d --build
docker compose logs -f             # "저장소: supabase" 가 보이면 OK
```

- `restart: unless-stopped` 라서 엄브렐을 재부팅해도 다시 뜬다.
- 포트 8787 이 다른 엄브렐 앱과 겹치면 `.env` 의 `PORT` 를 바꾼다.
- 업데이트: `git pull && docker compose up -d --build`
- SSH 대신 엄브렐 앱스토어의 Portainer(Stacks)에 `docker-compose.yml` 을 올려도 된다.

### 2. 가족 만들기 (처음 한 번)

```bash
docker compose run --rm babylog-mcp node dist/cli/create-family.js \
  --baby 하린 --birth 2026-11-16 --sex girl --me 엄마 --feed-interval 180
```

출력된 커넥터 URL 은 다시 볼 수 없으니 저장해 둔다.

### 3. Cloudflare Tunnel

1. 엄브렐 앱스토어에서 **Cloudflare Tunnel** 앱을 설치하고, 앱 안내대로 Cloudflare Zero Trust 에서 만든 터널 토큰을 넣는다.
2. Cloudflare Zero Trust → Networks → Tunnels → 그 터널 → **Public Hostname** 추가
   - Subdomain `babylog`, Domain `<내 도메인>`
   - Service: `HTTP` / `<엄브렐 내부 IP>:8787` (예: `192.168.0.10:8787`)
3. 확인: 브라우저에서 `https://babylog.<내 도메인>/` → `"ok":true` 가 보이면 연결된 것

이제 커넥터 URL(`https://babylog.<내 도메인>/mcp/<토큰>`)을 휴대폰 Claude 앱에 추가하면 된다.
주소는 공개되지만 토큰 없이는 401 이 난다. 토큰이 든 URL 은 비밀번호처럼 다룬다.

### 다른 곳에 배포

상태 없는(stateless) Streamable HTTP 서버라 `Dockerfile` 로 Fly.io, Render, Cloud Run 같은 어느 Docker 호스팅에도 올릴 수 있다.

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
