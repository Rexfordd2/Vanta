-- Controlled-beta enrollment invitations + durable auth abuse limits.
-- Forward-only. Does not alter existing accepted Auth users or roster rows.

-- ─── Enrollment invitation status ────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'enrollment_invitation_status'
      and n.nspname = 'public'
  ) then
    create type public.enrollment_invitation_status as enum (
      'pending',
      'accepted',
      'revoked',
      'expired',
      'superseded'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'enrollment_invitation_role'
      and n.nspname = 'public'
  ) then
    create type public.enrollment_invitation_role as enum (
      'athlete',
      'coach'
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'enrollment_delivery_status'
      and n.nspname = 'public'
  ) then
    create type public.enrollment_delivery_status as enum (
      'pending',
      'sent',
      'provider_failure',
      'suppressed'
    );
  end if;
end $$;

create table if not exists public.enrollment_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  role public.enrollment_invitation_role not null,
  invited_by uuid references public.profiles (id) on delete set null,
  team_id uuid references public.teams (id) on delete set null,
  -- SHA-256 hex of a cryptographically random opaque token (raw token never stored).
  token_hash text not null,
  status public.enrollment_invitation_status not null default 'pending',
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  auth_user_id uuid,
  delivery_status public.enrollment_delivery_status not null default 'pending',
  -- Non-sensitive provider error class only (never raw emails/tokens).
  delivery_error_code text,
  -- Non-sensitive audit metadata (booleans, ids hashes, timestamps).
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint enrollment_invitations_email_normalized
    check (email = lower(btrim(email))),
  constraint enrollment_invitations_token_hash_len
    check (char_length(token_hash) = 64),
  constraint enrollment_invitations_athlete_team
    check (
      (role = 'athlete' and team_id is not null)
      or (role = 'coach' and team_id is null)
    )
);

create unique index if not exists enrollment_invitations_token_hash_key
  on public.enrollment_invitations (token_hash);

-- At most one pending invitation per email+role (resend supersedes prior rows).
create unique index if not exists enrollment_invitations_pending_email_role_key
  on public.enrollment_invitations (email, role)
  where status = 'pending';

create index if not exists enrollment_invitations_email_status_idx
  on public.enrollment_invitations (email, status, created_at desc);

create index if not exists enrollment_invitations_inviter_idx
  on public.enrollment_invitations (invited_by, created_at desc);

create index if not exists enrollment_invitations_expires_idx
  on public.enrollment_invitations (expires_at)
  where status = 'pending';

alter table public.enrollment_invitations enable row level security;

-- No authenticated client policies — service role / server only.
comment on table public.enrollment_invitations is
  'Controlled-beta invite records. Role and email are server-authoritative. Raw invitation tokens are never stored; only SHA-256 digests.';

-- ─── Durable auth abuse rate limits (shared across serverless instances) ─────

create table if not exists public.auth_abuse_limits (
  bucket text not null,
  rate_key text not null,
  window_start timestamptz not null,
  hit_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (bucket, rate_key),
  constraint auth_abuse_limits_hit_count_nonneg check (hit_count >= 0)
);

alter table public.auth_abuse_limits enable row level security;

comment on table public.auth_abuse_limits is
  'Durable fixed-window counters for invite/auth email abuse controls. Keys must not contain raw tokens; emails should be hashed or truncated when stored.';

-- Atomic consume: mark pending invitation accepted only if still pending and unexpired.
create or replace function public.consume_enrollment_invitation(
  p_invitation_id uuid,
  p_auth_user_id uuid,
  p_email text
)
returns public.enrollment_invitations
language plpgsql
security definer
set search_path = public
as $$
declare
  consumed public.enrollment_invitations;
  normalized_email text := lower(btrim(p_email));
begin
  update public.enrollment_invitations
  set
    status = 'accepted',
    accepted_at = now(),
    auth_user_id = coalesce(auth_user_id, p_auth_user_id),
    updated_at = now()
  where id = p_invitation_id
    and status = 'pending'
    and email = normalized_email
    and expires_at > now()
  returning * into consumed;

  return consumed;
end;
$$;

revoke all on function public.consume_enrollment_invitation(uuid, uuid, text) from public;
grant execute on function public.consume_enrollment_invitation(uuid, uuid, text) to service_role;

comment on function public.consume_enrollment_invitation is
  'Race-safe single-use invitation consumption. Returns null when already used, revoked, expired, or email mismatch.';
