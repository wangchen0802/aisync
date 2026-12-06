import { Pool, types, type QueryResultRow } from "pg";

// Timestamps as ISO strings so they serialize cleanly into client components.
types.setTypeParser(1184, (v) => new Date(v).toISOString());
types.setTypeParser(1114, (v) => new Date(v + "Z").toISOString());
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1700, (v) => Number(v));
types.setTypeParser(20, (v) => Number(v));

// Every table is prefixed gtm_ so this app can share a database with SimReal Sync and Demand Radar.
const SCHEMA = `
select pg_advisory_xact_lock(727302);
create table if not exists gtm_users (
  id serial primary key,
  email text unique not null,
  name text,
  image text,
  role text not null default 'member',
  api_token text unique,
  created_at timestamptz not null default now()
);
create table if not exists gtm_settings (key text primary key, value text not null);
create table if not exists gtm_channels (
  key text primary key,
  enabled boolean not null default true,
  autopost boolean not null default false,
  daily_cap int not null default 1,
  min_gap_minutes int not null default 180,
  tz text not null default 'America/Los_Angeles',
  slots text[] not null default '{}',
  handle text not null default '',
  notes text not null default ''
);
create table if not exists gtm_facts (
  id serial primary key,
  text text not null,
  label text not null default '',
  must_say text not null default '',
  source text not null default '',
  approved boolean not null default false,
  archived boolean not null default false,
  created_by int references gtm_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists gtm_pillars (
  key text primary key,
  label text not null,
  audience text not null default '',
  description text not null default '',
  channels text[] not null default '{}',
  sort int not null default 0,
  archived boolean not null default false
);
create table if not exists gtm_materials (
  id serial primary key,
  kind text not null default 'note',
  title text not null default '',
  body text not null default '',
  url text not null default '',
  used boolean not null default false,
  created_by int references gtm_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists gtm_ideas (
  id serial primary key,
  title text not null,
  angle text not null default '',
  pillar text not null default '',
  kind text not null default 'insight',
  channels text[] not null default '{}',
  why text not null default '',
  refs text not null default '',
  status text not null default 'new',
  engine text not null default 'ai',
  created_by int references gtm_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists gtm_posts (
  id serial primary key,
  idea_id int references gtm_ideas(id) on delete set null,
  channel text not null,
  kind text not null default 'insight',
  lang text not null default 'en',
  title text not null default '',
  body text not null default '',
  target jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  risk text not null default 'high',
  findings jsonb not null default '[]'::jsonb,
  reasons text[] not null default '{}',
  ai_review jsonb,
  scheduled_at timestamptz,
  published_at timestamptz,
  external_id text,
  external_url text,
  error text,
  metrics jsonb not null default '{}'::jsonb,
  author text not null default 'agent',
  created_by int references gtm_users(id) on delete set null,
  approved_by int references gtm_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists gtm_posts_status_idx on gtm_posts(status, scheduled_at);
create index if not exists gtm_posts_channel_idx on gtm_posts(channel, coalesce(published_at, scheduled_at));
create table if not exists gtm_events (
  id serial primary key,
  post_id int references gtm_posts(id) on delete cascade,
  actor text not null,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists gtm_events_post_idx on gtm_events(post_id, created_at);
create index if not exists gtm_events_created_idx on gtm_events(created_at desc);
create table if not exists gtm_runs (
  id serial primary key,
  agent text not null,
  trigger text not null default 'manual',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary text not null default '',
  error text
);
`;

const dbUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.STORAGE_URL || process.env.NEON_DATABASE_URL || "";
export const dbConfigured = () => Boolean(dbUrl());

const g = globalThis as unknown as { __gtmPool?: Pool; __gtmSchema?: Promise<void> };

function pool(): Pool {
  if (!dbUrl()) throw new Error("DATABASE_URL 未配置。请在 Vercel 项目里连接一个 Postgres 数据库（Storage → Neon）。");
  if (!g.__gtmPool) g.__gtmPool = new Pool({ connectionString: dbUrl(), max: 5, idleTimeoutMillis: 10_000 });
  return g.__gtmPool;
}

function ensureSchema(): Promise<void> {
  if (!g.__gtmSchema) {
    g.__gtmSchema = pool()
      .query(SCHEMA)
      .then(async () => {
        const { seed } = await import("@/lib/seed");
        await seed();
      })
      .catch((e) => {
        g.__gtmSchema = undefined;
        throw e;
      });
  }
  return g.__gtmSchema;
}

export async function q<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const res = await pool().query<T>(text, params);
  return res.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

/** Raw query without the schema check — only for the seeder, which runs inside ensureSchema. */
export async function rawQ<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool().query<T>(text, params);
  return res.rows;
}

export async function getSetting(key: string, fallback = ""): Promise<string> {
  const r = await one<{ value: string }>("select value from gtm_settings where key = $1", [key]);
  return r?.value ?? fallback;
}

export async function setSetting(key: string, value: string) {
  await q("insert into gtm_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [key, value]);
}

export async function logEvent(postId: number | null, actor: string, action: string, detail = "") {
  await q("insert into gtm_events (post_id, actor, action, detail) values ($1, $2, $3, $4)", [postId, actor, action, detail.slice(0, 4000)]);
}
