import postgres from "postgres";
import { config } from "./config.js";

export const sql = postgres(config.databaseUrl, {
  max: 10,
  onnotice: () => {},
  ssl: /sslmode=require/.test(config.databaseUrl) ? "require" : undefined,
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
];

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
