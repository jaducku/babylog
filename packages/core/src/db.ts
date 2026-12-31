import postgres from "postgres";
import { coreConfig as config } from "./config.js";

export const sql = postgres(config.databaseUrl, {
  max: 10,
  // Close idle connections so a service with app sleep (admin, admin-mcp) is not kept awake by them.
  idle_timeout: 300,
  onnotice: () => {},
  ssl: /sslmode=require/.test(config.databaseUrl) ? "require" : undefined,
  connection: config.databaseRole && /^[a-z_][a-z0-9_]*$/.test(config.databaseRole) ? { options: `-c role=${config.databaseRole}` } : {},
});

const migrations: string[] = [
  `
  create table users (
    id uuid primary key default gen_random_uuid(),
    sub text not null unique,
    email text,
    name text,
    created_at timestamptz not null default now()
  );
  create table families (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    timezone text not null default 'Asia/Seoul',
    created_at timestamptz not null default now()
  );
  create table family_members (
    family_id uuid not null references families(id) on delete cascade,
    user_id uuid not null unique references users(id) on delete cascade,
    role text not null check (role in ('owner', 'member')),
    joined_at timestamptz not null default now(),
    primary key (family_id, user_id)
  );
  create table invites (
    code text primary key,
    family_id uuid not null references families(id) on delete cascade,
    created_by uuid not null references users(id),
    expires_at timestamptz not null,
    created_at timestamptz not null default now()
  );
  create table babies (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    name text not null,
    birth_date date,
    created_at timestamptz not null default now()
  );
  create table records (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    baby_id uuid not null references babies(id) on delete cascade,
    type text not null check (type in ('feeding', 'diaper')),
    at timestamptz not null,
    feed_kind text check (feed_kind in ('breast', 'formula', 'pumped')),
    side text check (side in ('left', 'right', 'both')),
    amount_ml integer check (amount_ml between 0 and 1000),
    duration_min integer check (duration_min between 0 and 300),
    diaper_kind text check (diaper_kind in ('wet', 'dirty', 'both')),
    stool_color text,
    stool_texture text,
    memo text,
    created_by uuid references users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create index records_baby_at on records (baby_id, at desc);
  create index records_family_at on records (family_id, at desc);
  `,
  // 2: operator observability. Tool calls are logged without arguments or results,
  // and the operator role can read only this table and aggregate views, never user data.
  `
  alter table users add column last_seen_at timestamptz;
  create table tool_calls (
    id bigserial primary key,
    at timestamptz not null default now(),
    user_id uuid references users(id) on delete set null,
    tool text not null,
    outcome text not null check (outcome in ('ok', 'user_error', 'rejected', 'server_error')),
    error_code text,
    duration_ms integer not null,
    client text
  );
  create index tool_calls_at on tool_calls (at desc);
  create index tool_calls_tool_at on tool_calls (tool, at desc);
  create index tool_calls_user_at on tool_calls (user_id, at desc);

  do $$ begin
    if not exists (select from pg_roles where rolname = 'babylog_operator') then
      create role babylog_operator nologin;
    end if;
  end $$;
  revoke all on all tables in schema public from babylog_operator;
  grant usage on schema public to babylog_operator;
  grant select on tool_calls to babylog_operator;

  -- Accounts as the operator sees them: ids and activity, no names or family data.
  create view operator_users as
    select u.id, u.created_at, u.last_seen_at, (m.user_id is not null) as in_family
    from users u left join family_members m on m.user_id = u.id;

  -- Service-wide daily totals (counts only).
  create view operator_daily as
    with days as (
      select generate_series((now() at time zone 'Asia/Seoul')::date - 89,
                             (now() at time zone 'Asia/Seoul')::date, interval '1 day')::date as day
    )
    select d.day,
      (select count(*) from users where (created_at at time zone 'Asia/Seoul')::date = d.day) as signups,
      (select count(distinct user_id) from tool_calls where (at at time zone 'Asia/Seoul')::date = d.day) as active_users,
      (select count(*) from records where (created_at at time zone 'Asia/Seoul')::date = d.day) as records_created,
      (select count(*) from tool_calls where (at at time zone 'Asia/Seoul')::date = d.day) as tool_calls,
      (select count(*) from tool_calls where (at at time zone 'Asia/Seoul')::date = d.day and outcome = 'server_error') as server_errors
    from days d;

  create view operator_totals as
    select (select count(*) from users) as users,
           (select count(*) from families) as families,
           (select count(*) from babies) as babies,
           (select count(*) from records) as records;

  grant select on operator_users, operator_daily, operator_totals to babylog_operator;
  `,
  // 3: formula as family master data. Products are registered once and picked when logging;
  // each can has its own expiry date and opened / finished dates. No operator grants.
  `
  create table formula_products (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    name text not null,
    use_within_days integer not null default 28 check (use_within_days between 1 and 365),
    memo text,
    archived boolean not null default false,
    created_at timestamptz not null default now()
  );
  create unique index formula_products_family_name on formula_products (family_id, lower(name)) where not archived;
  create table formula_cans (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    product_id uuid not null references formula_products(id) on delete cascade,
    expires_on date,
    opened_on date,
    finished_on date,
    created_by uuid references users(id) on delete set null,
    created_at timestamptz not null default now()
  );
  create index formula_cans_product on formula_cans (product_id) where finished_on is null;
  alter table records add column formula_product_id uuid references formula_products(id) on delete set null;
  `,
  // 4: formula cost. A product carries its can price and size and its mixing ratio
  // (serving_g of powder per serving_ml of water); a formula feeding stores what it cost
  // when it was logged, so a later price change does not rewrite history. No operator grants.
  `
  alter table formula_products
    add column price_won integer check (price_won between 0 and 10000000),
    add column can_grams integer check (can_grams between 1 and 100000),
    add column serving_g numeric(6,2) check (serving_g > 0),
    add column serving_ml integer check (serving_ml between 1 and 1000);
  alter table records add column formula_cost_won integer;
  `,
  // 5: price per can. Cans bought at different times cost different amounts; a feeding is
  // costed with the price of the can in use that day, else the product's default price.
  `
  alter table formula_cans add column price_won integer check (price_won between 0 and 10000000);
  `,
  // 6: formula feedings logged before any product was registered belong to the family's
  // product when it has exactly one; then cost every formula feeding that has no cost yet
  // (same formula as FORMULA_COST in repo.ts).
  `
  update records r set formula_product_id = s.product_id
  from (
    select family_id, (array_agg(id))[1] as product_id from formula_products
    where not archived group by family_id having count(*) = 1
  ) s
  where r.family_id = s.family_id and r.feed_kind = 'formula' and r.formula_product_id is null;
  update records r set formula_cost_won = (
    select round(r.amount_ml * p.serving_g * coalesce(c.price_won, p.price_won) / (p.serving_ml * p.can_grams))::int
    from formula_products p
    join families f on f.id = r.family_id
    left join lateral (
      select fc.price_won from formula_cans fc
      where fc.product_id = p.id and fc.opened_on is not null
        and fc.opened_on <= (r.at at time zone f.timezone)::date
        and (fc.finished_on is null or fc.finished_on >= (r.at at time zone f.timezone)::date)
      order by fc.opened_on desc, fc.created_at desc limit 1
    ) c on true
    where p.id = r.formula_product_id)
  where r.feed_kind = 'formula' and r.formula_cost_won is null and r.amount_ml is not null and r.formula_product_id is not null;
  `,
  // 7: global formula catalog: products sold in Korea, collected by us (data/formula_catalog.csv,
  // synced on every start by catalog.ts), not by users. A family's product may point at the
  // catalog entry it was picked from; its can size, mixing ratio and use-within days are copied
  // at that time, so catalog corrections never rewrite a family's costs. Rows dropped from the
  // CSV stay (families may point at them) with listed = false. Not user data: no family_id.
  `
  create table formula_catalog (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    market text not null check (market in ('kr', 'import')),
    maker text not null,
    brand text not null,
    name text not null,
    stage text,
    age_from_months smallint,
    age_to_months smallint,
    form text not null check (form in ('powder', 'stick', 'liquid')),
    can_grams integer check (can_grams between 1 and 100000),
    pack_count integer check (pack_count between 1 and 1000),
    serving_g numeric(6,2) check (serving_g > 0),
    serving_ml integer check (serving_ml between 1 and 1000),
    -- serving_ml is the water added ('water', e.g. European labels) or the milk made
    -- ('finished', Korean labels: "1스푼으로 40ml")
    serving_basis text check (serving_basis in ('water', 'finished')),
    use_within_days integer check (use_within_days between 1 and 365),
    kcal_per_100ml numeric(5,1),
    milk_base text,
    origin_country text,
    tags text[] not null default '{}',
    aliases text[] not null default '{}',
    barcode text,
    discontinued boolean not null default false,
    source_url text,
    verified_on date,
    listed boolean not null default true,
    updated_at timestamptz not null default now()
  );
  alter table formula_products add column catalog_id uuid references formula_catalog(id) on delete set null;
  `,
  // 8: the catalog is edited from chat by operators (manage_formula_catalog); the CSV only
  // seeds codes not in the table yet. notes keeps the research memo; updated_by who changed it last.
  `
  alter table formula_catalog
    add column notes text,
    add column updated_by uuid references users(id) on delete set null;
  -- a family product picked from the catalog keeps whether serving_ml is water or milk made
  alter table formula_products add column serving_basis text check (serving_basis in ('water', 'finished'));
  `,
  // 9: weight records. A weighing is a record of its own type with the weight in grams.
  `
  alter table records drop constraint records_type_check;
  alter table records add constraint records_type_check check (type in ('feeding', 'diaper', 'weight'));
  alter table records add column weight_g integer check (weight_g between 300 and 30000);
  alter table records add constraint records_weight_has_value check (type <> 'weight' or weight_g is not null);
  `,
  // 10: vaccinations. One row per shot given; national doses are matched to the schedule in
  // vaccines.ts by (vaccine, dose). User data: no operator grants.
  `
  create table vaccinations (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    baby_id uuid not null references babies(id) on delete cascade,
    vaccine text not null,
    dose smallint check (dose between 1 and 20),
    name text,
    given_on date not null,
    product text,
    place text,
    memo text,
    created_by uuid references users(id) on delete set null,
    created_at timestamptz not null default now()
  );
  create index vaccinations_baby on vaccinations (baby_id, given_on);
  create unique index vaccinations_baby_dose on vaccinations (baby_id, vaccine, dose) where dose is not null and vaccine <> 'flu';
  `,
  // 11: hosting on Supabase (also harmless on plain Postgres).
  // - The app's login is not a superuser there, and from Postgres 16 creating a role does not
  //   let its creator SET ROLE to it: grant it, so asOperator() keeps working.
  // - Supabase's Data API (PostgREST) reads schema public as anon / authenticated. Nothing of
  //   ours is meant for it: take away whatever those roles were given, now and for later tables.
  `
  do $$
  begin
    if current_setting('server_version_num')::int >= 160000 then
      if not pg_has_role(current_user, 'babylog_operator', 'SET') then
        execute format('grant babylog_operator to %I with inherit false, set true', current_user);
      end if;
    elsif not pg_has_role(current_user, 'babylog_operator', 'member') then
      execute format('grant babylog_operator to %I', current_user);
    end if;
    if exists (select from pg_roles where rolname = 'anon') and exists (select from pg_roles where rolname = 'authenticated') then
      revoke all on all tables in schema public from anon, authenticated;
      revoke all on all sequences in schema public from anon, authenticated;
      revoke all on all functions in schema public from anon, authenticated;
      alter default privileges in schema public revoke all on tables from anon, authenticated;
      alter default privileges in schema public revoke all on sequences from anon, authenticated;
      alter default privileges in schema public revoke all on functions from anon, authenticated;
    end if;
  end $$;
  `,
  // 12: nutrients per 100ml of prepared milk ({"protein_g": 1.4, ...}, names in nutrition.ts).
  // Null means never filled in, {} means an operator cleared them.
  `
  alter table formula_catalog add column nutrients jsonb check (jsonb_typeof(nutrients) = 'object');
  `,
  // 13: supplements (vitamin D drops, probiotics, ...). A family's product with what its label says
  // one serving holds; each time given is a record with the dose in the product's unit.
  // User data: no operator grants.
  `
  create table supplements (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    name text not null,
    unit text not null default '회',
    serving numeric(7,2) not null default 1 check (serving > 0),
    nutrients jsonb not null default '{}' check (jsonb_typeof(nutrients) = 'object'),
    memo text,
    archived boolean not null default false,
    created_by uuid references users(id) on delete set null,
    created_at timestamptz not null default now()
  );
  create unique index supplements_family_name on supplements (family_id, lower(name)) where not archived;
  alter table records drop constraint records_type_check;
  alter table records add constraint records_type_check check (type in ('feeding', 'diaper', 'weight', 'supplement'));
  alter table records add column supplement_id uuid references supplements(id) on delete set null;
  alter table records add column dose numeric(7,2) check (dose > 0);
  alter table records add constraint records_supplement_has_dose check (type <> 'supplement' or dose is not null);
  `,
  // 14: personal access tokens (tokens.ts), kept only as a SHA-256 hash; hint is the last few
  // characters, to tell them apart. No operator grants.
  `
  create table personal_tokens (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    name text not null,
    token_hash bytea not null unique,
    hint text not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    last_used_at timestamptz
  );
  create index personal_tokens_user on personal_tokens (user_id, created_at);
  `,
  // 15: a baby's basic facts and what is measured over time, kept apart. babies holds what does not
  // change (sex, size at birth). Each measurement (weight, temperature, height, head size) is a
  // record of its own type with its value in its own column, like weight since 9. Kinds and ranges
  // are in MEASURES (records.ts). User data: no operator grants.
  `
  alter table babies
    add column sex text check (sex in ('female', 'male')),
    add column birth_weight_g integer check (birth_weight_g between 300 and 8000),
    add column birth_height_mm integer check (birth_height_mm between 200 and 700);
  alter table records
    add column temp_c numeric(3,1) check (temp_c between 30 and 43),
    add column height_mm integer check (height_mm between 200 and 1300),
    add column head_mm integer check (head_mm between 200 and 600);
  alter table records drop constraint records_type_check;
  alter table records add constraint records_type_check
    check (type in ('feeding', 'diaper', 'weight', 'temperature', 'height', 'head', 'supplement'));
  alter table records add constraint records_measure_has_value check (
    (type <> 'temperature' or temp_c is not null)
    and (type <> 'height' or height_mm is not null)
    and (type <> 'head' or head_mm is not null));
  create index records_baby_type_at on records (baby_id, type, at desc);
  `,
  // 16: medicines beside supplements. Both are products given by the dose, so they share the table and
  // the 'supplement' record type; the kind tells them apart (a medicine has no label values and stays
  // out of the nutrition). User data: no operator grants.
  `
  alter table supplements add column kind text not null default 'supplement' check (kind in ('supplement', 'medicine'));
  `,
  // 17: the diary. What a member writes about a baby's day that belongs to no record: a line about a
  // moment (a bath, a first smile) or a page about the whole day. An entry is about a day in the family's
  // time zone, with a time of day when it is about a moment. It keeps its writer (author_id): entries are
  // to be shared between members later, and that will go by who wrote them. The short memo of a record
  // stays with its record (records.memo) and is shown beside the day's diary. User data: no operator grants.
  `
  create table diary_entries (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families(id) on delete cascade,
    baby_id uuid not null references babies(id) on delete cascade,
    day date not null,
    at_time time,
    body text not null check (char_length(body) between 1 and 4000),
    author_id uuid references users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create index diary_entries_baby_day on diary_entries (baby_id, day);
  `,
  // 18: the community. Unlike everything above, what is written here is read by every member of the
  // service, not by one family: a post, what was shared with it (a day's feedings or a diary entry, copied
  // when it was posted and without the baby's name), comments one level deep (a reply hangs under a
  // top-level comment; reply_to remembers which reply it answered), likes and reports. Writers are shown by
  // a nickname of their own choosing, never by the account's name or e-mail.
  // The operator moderates what was reported and nothing else: a view of the reported posts and comments
  // (as any member reads them, with no account id), and the right to set hidden_at.
  `
  create table community_profiles (
    user_id uuid primary key references users(id) on delete cascade,
    nickname text not null check (char_length(nickname) between 2 and 12),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create unique index community_profiles_nickname on community_profiles (lower(nickname));

  create table community_posts (
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null references users(id) on delete cascade,
    body text not null check (char_length(body) between 1 and 2000),
    shared jsonb check (jsonb_typeof(shared) = 'object'),
    created_at timestamptz not null default now(),
    hidden_at timestamptz
  );
  create index community_posts_at on community_posts (created_at desc);
  create index community_posts_author on community_posts (author_id, created_at desc);

  create table community_comments (
    id uuid primary key default gen_random_uuid(),
    post_id uuid not null references community_posts(id) on delete cascade,
    parent_id uuid references community_comments(id) on delete cascade,
    reply_to uuid references community_comments(id) on delete set null,
    author_id uuid not null references users(id) on delete cascade,
    body text not null check (char_length(body) between 1 and 1000),
    created_at timestamptz not null default now(),
    hidden_at timestamptz
  );
  create index community_comments_post on community_comments (post_id, created_at);
  create index community_comments_author on community_comments (author_id, created_at desc);

  create table community_likes (
    post_id uuid references community_posts(id) on delete cascade,
    comment_id uuid references community_comments(id) on delete cascade,
    user_id uuid not null references users(id) on delete cascade,
    created_at timestamptz not null default now(),
    check ((post_id is null) <> (comment_id is null))
  );
  create unique index community_likes_post on community_likes (post_id, user_id) where post_id is not null;
  create unique index community_likes_comment on community_likes (comment_id, user_id) where comment_id is not null;

  create table community_reports (
    id uuid primary key default gen_random_uuid(),
    post_id uuid references community_posts(id) on delete cascade,
    comment_id uuid references community_comments(id) on delete cascade,
    reporter_id uuid not null references users(id) on delete cascade,
    reason text not null check (reason in ('spam', 'abuse', 'privacy', 'other')),
    created_at timestamptz not null default now(),
    check ((post_id is null) <> (comment_id is null))
  );
  create unique index community_reports_post on community_reports (post_id, reporter_id) where post_id is not null;
  create unique index community_reports_comment on community_reports (comment_id, reporter_id) where comment_id is not null;

  create view operator_community_reports as
    select 'post'::text as kind, p.id, p.id as post_id, pr.nickname, p.body, p.shared, p.created_at, p.hidden_at,
           r.reports, r.reasons, r.reported_at
    from community_posts p
    join (select post_id, count(*)::int as reports, array_agg(distinct reason order by reason) as reasons, max(created_at) as reported_at
          from community_reports where post_id is not null group by post_id) r on r.post_id = p.id
    left join community_profiles pr on pr.user_id = p.author_id
    union all
    select 'comment'::text, c.id, c.post_id, pr.nickname, c.body, null::jsonb, c.created_at, c.hidden_at,
           r.reports, r.reasons, r.reported_at
    from community_comments c
    join (select comment_id, count(*)::int as reports, array_agg(distinct reason order by reason) as reasons, max(created_at) as reported_at
          from community_reports where comment_id is not null group by comment_id) r on r.comment_id = c.id
    left join community_profiles pr on pr.user_id = c.author_id;
  grant select on operator_community_reports to babylog_operator;
  grant select (id, hidden_at), update (hidden_at) on community_posts, community_comments to babylog_operator;
  `,
];

/**
 * Run queries as the operator: inside a transaction switched to the restricted
 * `babylog_operator` role, so the database itself refuses any read of user data.
 */
export function asOperator<T>(fn: (tx: postgres.TransactionSql) => Promise<T>, opts: { write?: boolean } = {}): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`set local role babylog_operator`;
    // Reads only, but for the one thing the role may change: hiding what was reported in the community.
    if (!opts.write) await tx`set local transaction read only`;
    return fn(tx);
  }) as Promise<T>;
}

export async function migrate(): Promise<void> {
  await sql`create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())`;
  await sql.begin(async (tx) => {
    // Serialize concurrent boots.
    await tx`select pg_advisory_xact_lock(424242)`;
    const rows = await tx<{ version: number }[]>`select version from schema_migrations`;
    const done = new Set(rows.map((r) => r.version));
    for (let i = 0; i < migrations.length; i++) {
      const version = i + 1;
      if (done.has(version)) continue;
      await tx.unsafe(migrations[i]!);
      await tx`insert into schema_migrations (version) values (${version})`;
      console.log(`migration ${version} applied`);
    }
  });
}
