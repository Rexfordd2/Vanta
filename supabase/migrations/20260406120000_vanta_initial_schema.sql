create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role') then
    create type public.user_role as enum ('athlete', 'coach', 'admin');
  end if;

  if not exists (select 1 from pg_type where typname = 'analysis_status') then
    create type public.analysis_status as enum (
      'queued',
      'processing',
      'completed',
      'failed',
      'needs_review',
      'published'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'session_status') then
    create type public.session_status as enum (
      'draft',
      'active',
      'processing',
      'completed',
      'cancelled'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'rep_band') then
    create type public.rep_band as enum (
      'elite',
      'solid',
      'developing',
      'needs_work',
      'critical'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'fault_severity') then
    create type public.fault_severity as enum ('critical', 'major', 'minor');
  end if;

  if not exists (select 1 from pg_type where typname = 'goal_type') then
    create type public.goal_type as enum (
      'score_target',
      'consistency',
      'volume',
      'review'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'goal_status') then
    create type public.goal_status as enum (
      'assigned',
      'in_progress',
      'completed',
      'expired',
      'cancelled'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'camera_angle') then
    create type public.camera_angle as enum (
      'front',
      'side',
      'rear',
      'three_quarter'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'movement_category') then
    create type public.movement_category as enum (
      'speed',
      'power',
      'stability',
      'agility'
    );
  end if;
end
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create or replace function public.storage_path_athlete_id(object_name text)
returns uuid
language sql
immutable
as $$
  select case
    when split_part(object_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      then split_part(object_name, '/', 1)::uuid
    else null
  end
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null,
  email text not null,
  full_name text not null,
  avatar_url text,
  phone text,
  onboarding_completed boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists profiles_email_key
  on public.profiles (lower(email));

create table if not exists public.coach_profiles (
  id uuid primary key references public.profiles (id) on delete cascade,
  organization_name text,
  title text,
  bio text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.athlete_profiles (
  id uuid primary key references public.profiles (id) on delete cascade,
  display_name text not null,
  first_name text,
  last_name text,
  graduation_year integer,
  primary_sport text,
  dominant_side text,
  date_of_birth date,
  height_cm numeric(5,2),
  weight_kg numeric(5,2),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  sport text not null,
  season text,
  age_group text,
  owner_coach_id uuid references public.coach_profiles (id) on delete set null,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.team_coaches (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  coach_id uuid not null references public.coach_profiles (id) on delete cascade,
  role text not null default 'head',
  is_active boolean not null default true,
  assigned_at timestamptz not null default timezone('utc', now()),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (team_id, coach_id)
);

create table if not exists public.team_athletes (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  jersey_number text,
  is_active boolean not null default true,
  joined_at timestamptz not null default timezone('utc', now()),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (team_id, athlete_id)
);

create table if not exists public.movement_profiles (
  id text primary key,
  name text not null,
  categories public.movement_category[] not null,
  description text not null,
  athlete_prompt text not null,
  phase smallint not null,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.scoring_models (
  id uuid primary key default gen_random_uuid(),
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  version text not null,
  name text not null,
  is_active boolean not null default true,
  trial_pass_threshold numeric(5,2) not null,
  metric_definitions jsonb not null default '{}'::jsonb,
  band_thresholds jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (movement_id, version)
);

create table if not exists public.fault_definitions (
  id text primary key,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  scoring_model_id uuid references public.scoring_models (id) on delete set null,
  name text not null,
  description text not null,
  severity public.fault_severity not null,
  component text not null,
  typical_score_range jsonb not null default '[]'::jsonb,
  detection_hints jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.cue_definitions (
  id text primary key,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  fault_id text not null references public.fault_definitions (id) on delete cascade,
  athlete_cue text not null,
  coach_note text not null,
  priority integer not null default 1,
  phase text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  coach_id uuid not null references public.coach_profiles (id) on delete cascade,
  team_id uuid references public.teams (id) on delete set null,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  goal_type public.goal_type not null,
  status public.goal_status not null default 'assigned',
  title text not null,
  description text,
  target_score numeric(5,2),
  baseline_score numeric(5,2),
  due_at timestamptz,
  completed_at timestamptz,
  config jsonb not null default '{}'::jsonb,
  result_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  coach_id uuid references public.coach_profiles (id) on delete set null,
  team_id uuid references public.teams (id) on delete set null,
  mission_id uuid references public.missions (id) on delete set null,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  status public.session_status not null default 'draft',
  camera_angle public.camera_angle,
  source text not null default 'athlete_capture',
  started_at timestamptz,
  ended_at timestamptz,
  device_metadata jsonb not null default '{}'::jsonb,
  session_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.rep_captures (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  camera_angle public.camera_angle,
  analysis_status public.analysis_status not null default 'queued',
  rep_band public.rep_band,
  primary_score numeric(5,2),
  storage_bucket text,
  video_path text,
  thumbnail_bucket text,
  thumbnail_path text,
  duration_ms integer,
  captured_at timestamptz not null default timezone('utc', now()),
  upload_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.pose_frames (
  id bigint generated always as identity primary key,
  rep_capture_id uuid not null references public.rep_captures (id) on delete cascade,
  frame_index integer not null,
  timestamp_ms integer not null,
  landmarks jsonb not null default '{}'::jsonb,
  confidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (rep_capture_id, frame_index)
);

create table if not exists public.rep_analyses (
  id uuid primary key default gen_random_uuid(),
  rep_capture_id uuid not null unique references public.rep_captures (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  scoring_model_id uuid references public.scoring_models (id) on delete set null,
  status public.analysis_status not null default 'queued',
  processor text,
  processor_version text,
  primary_score numeric(5,2),
  rep_band public.rep_band,
  next_action text,
  manual_review_required boolean not null default false,
  published_to_athlete boolean not null default false,
  confidence_summary jsonb not null default '{}'::jsonb,
  score_breakdown jsonb not null default '{}'::jsonb,
  raw_output jsonb not null default '{}'::jsonb,
  analyzed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.metric_scores (
  id uuid primary key default gen_random_uuid(),
  rep_analysis_id uuid not null references public.rep_analyses (id) on delete cascade,
  metric_key text not null,
  metric_label text not null,
  score numeric(5,2) not null,
  weight numeric(6,4) not null,
  score_band public.rep_band,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (rep_analysis_id, metric_key)
);

create table if not exists public.detected_faults (
  id uuid primary key default gen_random_uuid(),
  rep_analysis_id uuid not null references public.rep_analyses (id) on delete cascade,
  fault_id text not null references public.fault_definitions (id) on delete restrict,
  severity public.fault_severity not null,
  confidence jsonb not null default '{}'::jsonb,
  observation text,
  is_primary boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.recommended_cues (
  id uuid primary key default gen_random_uuid(),
  rep_analysis_id uuid not null references public.rep_analyses (id) on delete cascade,
  cue_id text not null references public.cue_definitions (id) on delete restrict,
  rank integer not null default 1,
  confidence jsonb not null default '{}'::jsonb,
  rationale text,
  is_primary boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.session_scores (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.sessions (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  best_rep_id uuid references public.rep_captures (id) on delete set null,
  rep_count integer not null default 0,
  overall_score numeric(5,2),
  average_score numeric(5,2),
  score_breakdown jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.trend_scores (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  movement_id text not null references public.movement_profiles (id) on delete cascade,
  session_id uuid references public.sessions (id) on delete set null,
  source text not null default 'session',
  trend_date date not null,
  score numeric(5,2) not null,
  baseline_score numeric(5,2),
  delta_score numeric(5,2),
  rolling_average numeric(5,2),
  score_breakdown jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  mission_id uuid references public.missions (id) on delete set null,
  movement_id text references public.movement_profiles (id) on delete set null,
  achievement_type text not null,
  title text not null,
  description text,
  artifact jsonb not null default '{}'::jsonb,
  earned_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.coach_reviews (
  id uuid primary key default gen_random_uuid(),
  rep_analysis_id uuid not null references public.rep_analyses (id) on delete cascade,
  rep_capture_id uuid not null references public.rep_captures (id) on delete cascade,
  athlete_id uuid not null references public.athlete_profiles (id) on delete cascade,
  coach_id uuid not null references public.coach_profiles (id) on delete cascade,
  corrected_score numeric(5,2),
  corrected_fault_id text references public.fault_definitions (id) on delete set null,
  corrected_cue_id text references public.cue_definitions (id) on delete set null,
  notes text,
  review_payload jsonb not null default '{}'::jsonb,
  reviewed_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.beta_leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  program_name text,
  athlete_count_range text,
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists beta_leads_email_key
  on public.beta_leads (lower(email));

create table if not exists public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  provider text not null default 'stripe',
  external_customer_id text,
  subscription_status text not null default 'inactive',
  plan_key text,
  billing_email text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid()
$$;

create or replace function public.is_team_coach(target_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1
    from public.team_coaches tc
    where tc.team_id = target_team_id
      and tc.coach_id = auth.uid()
      and tc.is_active
  )
$$;

create or replace function public.is_team_athlete(target_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1
    from public.team_athletes ta
    where ta.team_id = target_team_id
      and ta.athlete_id = auth.uid()
      and ta.is_active
  )
$$;

create or replace function public.is_assigned_athlete(target_athlete_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1
    from public.team_coaches tc
    join public.team_athletes ta
      on ta.team_id = tc.team_id
    where tc.coach_id = auth.uid()
      and tc.is_active
      and ta.is_active
      and ta.athlete_id = target_athlete_id
  )
$$;

create or replace function public.is_shared_team_coach(target_coach_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1
    from public.team_coaches self_tc
    join public.team_coaches target_tc
      on target_tc.team_id = self_tc.team_id
    where self_tc.coach_id = auth.uid()
      and target_tc.coach_id = target_coach_id
      and self_tc.is_active
      and target_tc.is_active
  )
$$;

create unique index if not exists billing_customers_external_customer_id_key
  on public.billing_customers (external_customer_id)
  where external_customer_id is not null;

create index if not exists teams_owner_coach_id_idx on public.teams (owner_coach_id);
create index if not exists team_coaches_team_id_idx on public.team_coaches (team_id);
create index if not exists team_coaches_coach_id_idx on public.team_coaches (coach_id);
create index if not exists team_athletes_team_id_idx on public.team_athletes (team_id);
create index if not exists team_athletes_athlete_id_idx on public.team_athletes (athlete_id);
create index if not exists sessions_athlete_id_idx on public.sessions (athlete_id);
create index if not exists sessions_team_id_idx on public.sessions (team_id);
create index if not exists sessions_mission_id_idx on public.sessions (mission_id);
create index if not exists rep_captures_session_id_idx on public.rep_captures (session_id);
create index if not exists rep_captures_athlete_id_idx on public.rep_captures (athlete_id);
create index if not exists rep_captures_analysis_status_idx on public.rep_captures (analysis_status);
create index if not exists pose_frames_rep_capture_id_idx on public.pose_frames (rep_capture_id);
create index if not exists rep_analyses_athlete_id_idx on public.rep_analyses (athlete_id);
create index if not exists rep_analyses_session_id_idx on public.rep_analyses (session_id);
create index if not exists rep_analyses_status_idx on public.rep_analyses (status);
create index if not exists metric_scores_rep_analysis_id_idx on public.metric_scores (rep_analysis_id);
create index if not exists detected_faults_rep_analysis_id_idx on public.detected_faults (rep_analysis_id);
create index if not exists recommended_cues_rep_analysis_id_idx on public.recommended_cues (rep_analysis_id);
create index if not exists trend_scores_athlete_movement_date_idx
  on public.trend_scores (athlete_id, movement_id, trend_date desc);
create index if not exists achievements_athlete_id_idx on public.achievements (athlete_id);
create index if not exists missions_athlete_id_idx on public.missions (athlete_id);
create index if not exists missions_coach_id_idx on public.missions (coach_id);
create index if not exists coach_reviews_rep_analysis_id_idx on public.coach_reviews (rep_analysis_id);

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists set_coach_profiles_updated_at on public.coach_profiles;
create trigger set_coach_profiles_updated_at
before update on public.coach_profiles
for each row execute function public.set_updated_at();

drop trigger if exists set_athlete_profiles_updated_at on public.athlete_profiles;
create trigger set_athlete_profiles_updated_at
before update on public.athlete_profiles
for each row execute function public.set_updated_at();

drop trigger if exists set_teams_updated_at on public.teams;
create trigger set_teams_updated_at
before update on public.teams
for each row execute function public.set_updated_at();

drop trigger if exists set_team_coaches_updated_at on public.team_coaches;
create trigger set_team_coaches_updated_at
before update on public.team_coaches
for each row execute function public.set_updated_at();

drop trigger if exists set_team_athletes_updated_at on public.team_athletes;
create trigger set_team_athletes_updated_at
before update on public.team_athletes
for each row execute function public.set_updated_at();

drop trigger if exists set_movement_profiles_updated_at on public.movement_profiles;
create trigger set_movement_profiles_updated_at
before update on public.movement_profiles
for each row execute function public.set_updated_at();

drop trigger if exists set_scoring_models_updated_at on public.scoring_models;
create trigger set_scoring_models_updated_at
before update on public.scoring_models
for each row execute function public.set_updated_at();

drop trigger if exists set_fault_definitions_updated_at on public.fault_definitions;
create trigger set_fault_definitions_updated_at
before update on public.fault_definitions
for each row execute function public.set_updated_at();

drop trigger if exists set_cue_definitions_updated_at on public.cue_definitions;
create trigger set_cue_definitions_updated_at
before update on public.cue_definitions
for each row execute function public.set_updated_at();

drop trigger if exists set_missions_updated_at on public.missions;
create trigger set_missions_updated_at
before update on public.missions
for each row execute function public.set_updated_at();

drop trigger if exists set_sessions_updated_at on public.sessions;
create trigger set_sessions_updated_at
before update on public.sessions
for each row execute function public.set_updated_at();

drop trigger if exists set_rep_captures_updated_at on public.rep_captures;
create trigger set_rep_captures_updated_at
before update on public.rep_captures
for each row execute function public.set_updated_at();

drop trigger if exists set_rep_analyses_updated_at on public.rep_analyses;
create trigger set_rep_analyses_updated_at
before update on public.rep_analyses
for each row execute function public.set_updated_at();

drop trigger if exists set_session_scores_updated_at on public.session_scores;
create trigger set_session_scores_updated_at
before update on public.session_scores
for each row execute function public.set_updated_at();

drop trigger if exists set_coach_reviews_updated_at on public.coach_reviews;
create trigger set_coach_reviews_updated_at
before update on public.coach_reviews
for each row execute function public.set_updated_at();

drop trigger if exists set_billing_customers_updated_at on public.billing_customers;
create trigger set_billing_customers_updated_at
before update on public.billing_customers
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.coach_profiles enable row level security;
alter table public.athlete_profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_coaches enable row level security;
alter table public.team_athletes enable row level security;
alter table public.movement_profiles enable row level security;
alter table public.scoring_models enable row level security;
alter table public.fault_definitions enable row level security;
alter table public.cue_definitions enable row level security;
alter table public.sessions enable row level security;
alter table public.rep_captures enable row level security;
alter table public.pose_frames enable row level security;
alter table public.rep_analyses enable row level security;
alter table public.metric_scores enable row level security;
alter table public.detected_faults enable row level security;
alter table public.recommended_cues enable row level security;
alter table public.session_scores enable row level security;
alter table public.trend_scores enable row level security;
alter table public.missions enable row level security;
alter table public.achievements enable row level security;
alter table public.coach_reviews enable row level security;
alter table public.beta_leads enable row level security;
alter table public.billing_customers enable row level security;

drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select"
on public.profiles
for select
to authenticated
using (
  id = auth.uid()
  or public.is_assigned_athlete(id)
);

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self"
on public.profiles
for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "coach_profiles_select" on public.coach_profiles;
create policy "coach_profiles_select"
on public.coach_profiles
for select
to authenticated
using (
  id = auth.uid()
  or public.is_shared_team_coach(id)
  or exists (
    select 1
    from public.team_coaches tc
    where tc.coach_id = id
      and public.is_team_athlete(tc.team_id)
  )
);

drop policy if exists "coach_profiles_insert_self" on public.coach_profiles;
create policy "coach_profiles_insert_self"
on public.coach_profiles
for insert
to authenticated
with check (
  id = auth.uid()
  and public.current_user_role() = 'coach'
);

drop policy if exists "coach_profiles_update_self" on public.coach_profiles;
create policy "coach_profiles_update_self"
on public.coach_profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "athlete_profiles_select" on public.athlete_profiles;
create policy "athlete_profiles_select"
on public.athlete_profiles
for select
to authenticated
using (
  id = auth.uid()
  or public.is_assigned_athlete(id)
);

drop policy if exists "athlete_profiles_insert_self" on public.athlete_profiles;
create policy "athlete_profiles_insert_self"
on public.athlete_profiles
for insert
to authenticated
with check (
  id = auth.uid()
  and public.current_user_role() = 'athlete'
);

drop policy if exists "athlete_profiles_update_self" on public.athlete_profiles;
create policy "athlete_profiles_update_self"
on public.athlete_profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "teams_select" on public.teams;
create policy "teams_select"
on public.teams
for select
to authenticated
using (
  public.is_team_coach(id)
  or public.is_team_athlete(id)
);

drop policy if exists "teams_insert_coach" on public.teams;
create policy "teams_insert_coach"
on public.teams
for insert
to authenticated
with check (
  owner_coach_id = auth.uid()
  and public.current_user_role() = 'coach'
);

drop policy if exists "teams_update_team_coach" on public.teams;
create policy "teams_update_team_coach"
on public.teams
for update
to authenticated
using (public.is_team_coach(id))
with check (public.is_team_coach(id));

drop policy if exists "team_coaches_select" on public.team_coaches;
create policy "team_coaches_select"
on public.team_coaches
for select
to authenticated
using (
  coach_id = auth.uid()
  or public.is_team_coach(team_id)
  or public.is_team_athlete(team_id)
);

drop policy if exists "team_coaches_insert_team_coach" on public.team_coaches;
create policy "team_coaches_insert_team_coach"
on public.team_coaches
for insert
to authenticated
with check (
  public.is_team_coach(team_id)
  or (
    coach_id = auth.uid()
    and public.current_user_role() = 'coach'
  )
);

drop policy if exists "team_coaches_update_team_coach" on public.team_coaches;
create policy "team_coaches_update_team_coach"
on public.team_coaches
for update
to authenticated
using (public.is_team_coach(team_id))
with check (public.is_team_coach(team_id));

drop policy if exists "team_athletes_select" on public.team_athletes;
create policy "team_athletes_select"
on public.team_athletes
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_team_coach(team_id)
);

drop policy if exists "team_athletes_insert_team_coach" on public.team_athletes;
create policy "team_athletes_insert_team_coach"
on public.team_athletes
for insert
to authenticated
with check (public.is_team_coach(team_id));

drop policy if exists "team_athletes_update_team_coach" on public.team_athletes;
create policy "team_athletes_update_team_coach"
on public.team_athletes
for update
to authenticated
using (public.is_team_coach(team_id))
with check (public.is_team_coach(team_id));

drop policy if exists "movement_profiles_read" on public.movement_profiles;
create policy "movement_profiles_read"
on public.movement_profiles
for select
to authenticated
using (true);

drop policy if exists "scoring_models_read" on public.scoring_models;
create policy "scoring_models_read"
on public.scoring_models
for select
to authenticated
using (true);

drop policy if exists "fault_definitions_read" on public.fault_definitions;
create policy "fault_definitions_read"
on public.fault_definitions
for select
to authenticated
using (true);

drop policy if exists "cue_definitions_read" on public.cue_definitions;
create policy "cue_definitions_read"
on public.cue_definitions
for select
to authenticated
using (true);

drop policy if exists "missions_select" on public.missions;
create policy "missions_select"
on public.missions
for select
to authenticated
using (
  athlete_id = auth.uid()
  or coach_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "missions_insert_coach" on public.missions;
create policy "missions_insert_coach"
on public.missions
for insert
to authenticated
with check (
  coach_id = auth.uid()
  and public.current_user_role() = 'coach'
  and (
    team_id is null
    or public.is_team_coach(team_id)
  )
);

drop policy if exists "missions_update_owner" on public.missions;
create policy "missions_update_owner"
on public.missions
for update
to authenticated
using (
  coach_id = auth.uid()
  or athlete_id = auth.uid()
)
with check (
  coach_id = auth.uid()
  or athlete_id = auth.uid()
);

drop policy if exists "sessions_select" on public.sessions;
create policy "sessions_select"
on public.sessions
for select
to authenticated
using (
  athlete_id = auth.uid()
  or coach_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "sessions_insert" on public.sessions;
create policy "sessions_insert"
on public.sessions
for insert
to authenticated
with check (
  athlete_id = auth.uid()
  or (
    coach_id = auth.uid()
    and public.is_assigned_athlete(athlete_id)
  )
);

drop policy if exists "sessions_update" on public.sessions;
create policy "sessions_update"
on public.sessions
for update
to authenticated
using (
  athlete_id = auth.uid()
  or coach_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
)
with check (
  athlete_id = auth.uid()
  or coach_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "rep_captures_select" on public.rep_captures;
create policy "rep_captures_select"
on public.rep_captures
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "rep_captures_insert" on public.rep_captures;
create policy "rep_captures_insert"
on public.rep_captures
for insert
to authenticated
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "rep_captures_update" on public.rep_captures;
create policy "rep_captures_update"
on public.rep_captures
for update
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
)
with check (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "pose_frames_select" on public.pose_frames;
create policy "pose_frames_select"
on public.pose_frames
for select
to authenticated
using (
  exists (
    select 1
    from public.rep_captures rc
    where rc.id = pose_frames.rep_capture_id
      and (
        rc.athlete_id = auth.uid()
        or public.is_assigned_athlete(rc.athlete_id)
      )
  )
);

drop policy if exists "rep_analyses_select" on public.rep_analyses;
create policy "rep_analyses_select"
on public.rep_analyses
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "metric_scores_select" on public.metric_scores;
create policy "metric_scores_select"
on public.metric_scores
for select
to authenticated
using (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = metric_scores.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

drop policy if exists "detected_faults_select" on public.detected_faults;
create policy "detected_faults_select"
on public.detected_faults
for select
to authenticated
using (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = detected_faults.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

drop policy if exists "recommended_cues_select" on public.recommended_cues;
create policy "recommended_cues_select"
on public.recommended_cues
for select
to authenticated
using (
  exists (
    select 1
    from public.rep_analyses ra
    where ra.id = recommended_cues.rep_analysis_id
      and (
        ra.athlete_id = auth.uid()
        or public.is_assigned_athlete(ra.athlete_id)
      )
  )
);

drop policy if exists "session_scores_select" on public.session_scores;
create policy "session_scores_select"
on public.session_scores
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "trend_scores_select" on public.trend_scores;
create policy "trend_scores_select"
on public.trend_scores
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "achievements_select" on public.achievements;
create policy "achievements_select"
on public.achievements
for select
to authenticated
using (
  athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "coach_reviews_select" on public.coach_reviews;
create policy "coach_reviews_select"
on public.coach_reviews
for select
to authenticated
using (
  coach_id = auth.uid()
  or athlete_id = auth.uid()
  or public.is_assigned_athlete(athlete_id)
);

drop policy if exists "coach_reviews_insert" on public.coach_reviews;
create policy "coach_reviews_insert"
on public.coach_reviews
for insert
to authenticated
with check (
  coach_id = auth.uid()
  and public.is_assigned_athlete(athlete_id)
);

drop policy if exists "coach_reviews_update" on public.coach_reviews;
create policy "coach_reviews_update"
on public.coach_reviews
for update
to authenticated
using (coach_id = auth.uid())
with check (coach_id = auth.uid());

drop policy if exists "beta_leads_insert_public" on public.beta_leads;
create policy "beta_leads_insert_public"
on public.beta_leads
for insert
to anon, authenticated
with check (true);

drop policy if exists "billing_customers_select_self" on public.billing_customers;
create policy "billing_customers_select_self"
on public.billing_customers
for select
to authenticated
using (profile_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'rep-videos',
    'rep-videos',
    false,
    157286400,
    array['video/mp4', 'video/quicktime', 'video/webm']
  ),
  (
    'rep-thumbnails',
    'rep-thumbnails',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "rep_videos_read" on storage.objects;
create policy "rep_videos_read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'rep-videos'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_videos_insert" on storage.objects;
create policy "rep_videos_insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'rep-videos'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_videos_update" on storage.objects;
create policy "rep_videos_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'rep-videos'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
)
with check (
  bucket_id = 'rep-videos'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_thumbnails_read" on storage.objects;
create policy "rep_thumbnails_read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'rep-thumbnails'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_thumbnails_insert" on storage.objects;
create policy "rep_thumbnails_insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'rep-thumbnails'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);

drop policy if exists "rep_thumbnails_update" on storage.objects;
create policy "rep_thumbnails_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'rep-thumbnails'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
)
with check (
  bucket_id = 'rep-thumbnails'
  and (
    public.storage_path_athlete_id(name) = auth.uid()
    or public.is_assigned_athlete(public.storage_path_athlete_id(name))
  )
);
