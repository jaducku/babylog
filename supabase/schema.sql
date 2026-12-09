-- ─────────────────────────────────────────────────────────
-- babylog — Supabase 스키마 (MCP 서버용)
--
-- 접근은 MCP 서버만 한다. 서버는 service role 키로 접속하고,
-- 가족 구성원은 각자의 커넥터 URL 토큰으로 구분한다.
-- 모든 테이블에 RLS를 켜고 정책을 두지 않으므로, anon/authenticated 키로는 아무것도 읽을 수 없다.
--
-- mcp/src/domain/types.ts 와 1:1로 대응한다.
-- ─────────────────────────────────────────────────────────

create table public.families (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  timezone    text not null default 'Asia/Seoul',
  created_at  timestamptz not null default now()
);

create table public.family_members (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families on delete cascade,
  relation    text not null,                          -- 엄마, 아빠, 할머니 …
  role        text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
  created_at  timestamptz not null default now(),
  removed_at  timestamptz                             -- 가족에서 뺀 사람. 기록의 작성자 표시는 남긴다
);
create index family_members_family on public.family_members (family_id);

-- 커넥터 URL 토큰. 원문은 저장하지 않고 SHA-256 해시만 둔다.
create table public.member_tokens (
  token_hash    text primary key,
  member_id     uuid not null references public.family_members on delete cascade,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index member_tokens_member on public.member_tokens (member_id);

create table public.babies (
  id                 uuid primary key default gen_random_uuid(),
  family_id          uuid not null references public.families on delete cascade,
  name               text not null,
  birth_date         date not null,
  sex                text check (sex in ('girl', 'boy')),
  feed_interval_min  int check (feed_interval_min between 30 and 600),  -- null 이면 다음 수유 예정 계산 안 함
  created_at         timestamptz not null default now()
);
create index babies_family on public.babies (family_id);

-- 기록은 한 테이블 + 종류별 jsonb.
--   feed      {method, amountMl?, leftSec?, rightSec?}
--   diaper    {pee, poo, pooColor?, pooTexture?}
--   sleep     {endAt, place?}          (at = 잠든 시각)
--   growth    {weightKg?, heightCm?, headCm?}
--   hospital  {visitType, place?, title?, vaccines?, nextAt?}
create table public.records (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families on delete cascade,
  baby_id     uuid not null references public.babies on delete cascade,
  kind        text not null check (kind in ('feed', 'diaper', 'sleep', 'growth', 'hospital')),
  at          timestamptz not null,
  data        jsonb not null default '{}',
  memo        text,
  created_by  uuid references public.family_members on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index records_baby_at on public.records (family_id, baby_id, at desc);
create index records_baby_kind_at on public.records (family_id, baby_id, kind, at desc);

-- 진행 중인 모유 수유 (아기당 1개). 가족 모두가 같은 타이머를 본다.
create table public.active_feedings (
  baby_id          uuid primary key references public.babies on delete cascade,
  family_id        uuid not null references public.families on delete cascade,
  started_by       uuid references public.family_members on delete set null,
  started_at       timestamptz not null,
  side             text check (side in ('left', 'right')),   -- null 이면 일시정지
  side_started_at  timestamptz,
  left_sec         int not null default 0,
  right_sec        int not null default 0
);

-- 진행 중인 잠 (아기당 1개)
create table public.active_sleeps (
  baby_id     uuid primary key references public.babies on delete cascade,
  family_id   uuid not null references public.families on delete cascade,
  started_by  uuid references public.family_members on delete set null,
  started_at  timestamptz not null
);

-- RLS: 켜기만 하고 정책은 두지 않는다 → service role(서버)만 접근 가능
alter table public.families        enable row level security;
alter table public.family_members  enable row level security;
alter table public.member_tokens   enable row level security;
alter table public.babies          enable row level security;
alter table public.records         enable row level security;
alter table public.active_feedings enable row level security;
alter table public.active_sleeps   enable row level security;
