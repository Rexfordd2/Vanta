-- Persist last upload/analysis failure message for athlete-facing retry flows.
alter table public.rep_captures
  add column if not exists upload_error text;

comment on column public.rep_captures.upload_error is
  'Optional human-readable error from upload stamp or analysis pipeline (cleared on success when applicable).';
