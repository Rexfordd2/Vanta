-- Athlete Houze sharing links.
--
-- One row per Vanta athlete who has paired their Vanta account with an
-- Athlete Houze athlete by redeeming a one-time pairing code. Vanta sends
-- assessment reports for real athletes only while their row reads 'linked'.
--
-- Athletes can read their own row. Only the server (service role) writes, and
-- only after Athlete Houze has confirmed the pairing or the disconnect.

create table if not exists public.athlete_houze_links (
  athlete_id uuid primary key references auth.users (id) on delete cascade,
  status text not null check (status in ('linked', 'disconnected')),
  houze_identity_id uuid,
  linked_at timestamptz,
  disconnected_at timestamptz,
  consent_text_version text not null default 'athlete-houze-sharing-v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.athlete_houze_links is
  'Vanta athlete to Athlete Houze pairing. Reports for real athletes are sent only while status = linked.';

drop trigger if exists athlete_houze_links_set_updated_at on public.athlete_houze_links;
create trigger athlete_houze_links_set_updated_at
before update on public.athlete_houze_links
for each row execute function public.set_updated_at();

alter table public.athlete_houze_links enable row level security;

drop policy if exists "athlete_houze_links_select_own" on public.athlete_houze_links;
create policy "athlete_houze_links_select_own"
on public.athlete_houze_links
for select
to authenticated
using (athlete_id = auth.uid());

-- No insert, update or delete policies: writes go through the server only.
revoke insert, update, delete on public.athlete_houze_links from anon, authenticated;
grant select on public.athlete_houze_links to authenticated;
