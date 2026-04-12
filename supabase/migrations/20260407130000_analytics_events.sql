-- Analytics events table — lightweight event ingestion for internal KPI tracking.
-- Written via /api/events using the service role key.
-- RLS is enabled; no user-facing policies are needed (service role bypasses RLS).

create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  name text not null,
  props jsonb not null default '{}'::jsonb,
  session_id text,
  ts timestamptz not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists analytics_events_name_idx
  on public.analytics_events (name);

create index if not exists analytics_events_ts_idx
  on public.analytics_events (ts desc);

create index if not exists analytics_events_created_at_idx
  on public.analytics_events (created_at desc);

alter table public.analytics_events enable row level security;
