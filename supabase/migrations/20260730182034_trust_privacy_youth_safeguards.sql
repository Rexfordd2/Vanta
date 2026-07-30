-- Trust layer: youth age-band metadata, privacy request queue, private-by-default
-- sharing flags. Does not invent legal conclusions; operational scaffolding only.

-- ─── Athlete youth / sharing metadata (settings JSON keys documented in code) ─
-- athlete_profiles.settings keys (conservative defaults when absent):
--   age_band: 'under_13' | '13_to_15' | '16_to_17' | '18_plus'
--   guardian_email: string | null  (minors only; not a verified guardian account)
--   guardian_attestation_at: timestamptz ISO string | null
--   video_consent_at: timestamptz ISO string | null
--   profile_sharing_enabled: boolean (default false)
--   video_sharing_enabled: boolean (default false)

comment on column public.athlete_profiles.settings is
  'JSON athlete preferences. Trust defaults: profile_sharing_enabled=false, video_sharing_enabled=false; age_band + guardian fields for youth workflow.';

comment on column public.athlete_profiles.date_of_birth is
  'Optional DOB. Prefer age_band in settings for product gates; DOB handling is subject to attorney review.';

-- ─── Privacy / DSAR request queue (operator-handled; no auto-delete of auth) ──

create type public.privacy_request_kind as enum (
  'account_deletion',
  'data_export',
  'video_deletion'
);

create type public.privacy_request_status as enum (
  'queued',
  'in_review',
  'completed',
  'rejected',
  'cancelled'
);

create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  kind public.privacy_request_kind not null,
  status public.privacy_request_status not null default 'queued',
  reason text,
  details jsonb not null default '{}'::jsonb,
  target_rep_capture_id uuid references public.rep_captures (id) on delete set null,
  target_session_id uuid references public.sessions (id) on delete set null,
  operator_notes text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists privacy_requests_requester_idx
  on public.privacy_requests (requester_id, created_at desc);

create index if not exists privacy_requests_status_idx
  on public.privacy_requests (status, kind);

alter table public.privacy_requests enable row level security;

-- Requesters can insert and read their own requests only.
create policy privacy_requests_select_own
  on public.privacy_requests
  for select
  to authenticated
  using (requester_id = auth.uid());

create policy privacy_requests_insert_own
  on public.privacy_requests
  for insert
  to authenticated
  with check (requester_id = auth.uid());

-- No update/delete for authenticated clients — operators use service role.

comment on table public.privacy_requests is
  'User-initiated account deletion, export, and video deletion requests. Fulfilled by operators; not an automatic wipe.';

-- Soft retention annotation for analytics (no PII columns added).
comment on table public.analytics_events is
  'Product telemetry. Do not store emails, raw video URLs, or free-text PII in props. Retention: see docs/VANTA_DATA_MAP.md (operator policy; attorney review pending).';
