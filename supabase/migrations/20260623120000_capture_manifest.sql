-- Additive capture manifest persistence for rep_captures and training game linkage.

alter table public.rep_captures
  add column if not exists capture_manifest jsonb not null default '{}'::jsonb,
  add column if not exists capture_tag text,
  add column if not exists capture_quality_score numeric(5,2),
  add column if not exists challenge_attempt_id uuid
    references public.challenge_attempts (id) on delete set null;

alter table public.challenge_attempts
  add column if not exists rep_capture_id uuid
    references public.rep_captures (id) on delete set null;

comment on column public.rep_captures.capture_manifest is
  'Client-authored capture manifest (device, setup quality, rhythm, game context). Pipeline state stays in upload_metadata.';

create index if not exists rep_captures_capture_manifest_gin_idx
  on public.rep_captures using gin (capture_manifest jsonb_path_ops);

create index if not exists rep_captures_challenge_attempt_id_idx
  on public.rep_captures (challenge_attempt_id);

create index if not exists challenge_attempts_rep_capture_id_idx
  on public.challenge_attempts (rep_capture_id);
