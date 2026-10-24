-- Durable Houze delivery for a persisted Vanta assessment.
-- The analysis row is independent of this queue. Browser credentials cannot write it.
create table if not exists public.athlete_houze_delivery_outbox (
  vanta_user_id uuid not null references auth.users (id) on delete cascade,
  event_id text not null,
  idempotency_key text not null,
  schema_version text not null default '1.0.0',
  occurred_at timestamptz not null,
  report jsonb not null,
  status text not null check (status in ('pending', 'sending', 'accepted', 'unattached', 'failed', 'held')),
  attempt_count integer not null default 0 check (attempt_count >= 0 and attempt_count <= 8),
  next_attempt_at timestamptz not null default now(),
  receiver_status integer,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (vanta_user_id, event_id)
);

alter table public.athlete_houze_delivery_outbox enable row level security;

drop policy if exists "Athletes read own Houze deliveries" on public.athlete_houze_delivery_outbox;
create policy "Athletes read own Houze deliveries"
on public.athlete_houze_delivery_outbox
for select
to authenticated
using ((select auth.uid()) = vanta_user_id);

drop policy if exists "Athletes insert own Houze deliveries" on public.athlete_houze_delivery_outbox;
drop policy if exists "Athletes update own Houze deliveries" on public.athlete_houze_delivery_outbox;

revoke all on public.athlete_houze_delivery_outbox from anon, authenticated;
grant select on public.athlete_houze_delivery_outbox to authenticated;
grant select, insert, update, delete on public.athlete_houze_delivery_outbox to service_role;
