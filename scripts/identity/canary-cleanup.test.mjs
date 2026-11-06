import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_ISSUER,
  applyCanaryPlan,
  canaryCleanupCallsFullReset,
  planCanaryCleanup,
  uncoveredForeignKeys,
} from "./canary-cleanup.mjs";

const PSQL = "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SESSION_A = "33333333-3333-4333-8333-333333333333";
const SESSION_B = "44444444-4444-4444-8444-444444444444";
const CAPTURE_A = "55555555-5555-4555-8555-555555555555";
const CAPTURE_B = "66666666-6666-4666-8666-666666666666";
const FRAME_A = "77777777-7777-4777-8777-777777777777";
const FRAME_B = "88888888-8888-4888-8888-888888888888";
const EXTRA_FRAME = "99999999-9999-4999-8999-999999999999";
const TRACK_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TRACK_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PRESET = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ORPHAN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const AUTH_B = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const SUBJECT_A = "user_CanaryA111";
const SUBJECT_B = "user_AthleteB222";
const KEY_A1 = `${A}/session/one.mp4`;
const KEY_A2 = `${A}/session/two.mp4`;
const KEY_B = `${B}/session/keep.mp4`;
const KEY_ORPHAN = `${ORPHAN}/orphan.mp4`;

function psql(database, sql) {
  return execFileSync(PSQL, ["-h", "127.0.0.1", "-p", "5434", "-U", "vanta_canary", "-d", database, "-v", "ON_ERROR_STOP=1", "-At"], {
    input: sql,
    encoding: "utf8",
  });
}

function database() {
  return {
    async query(sql) {
      const output = psql("canary_proof", `select coalesce(json_agg(r), '[]'::json) from (${sql}) r;`);
      return JSON.parse(output.trim() || "[]");
    },
    async run(sql) {
      try {
        psql("canary_proof", sql);
        return { ok: true, message: "" };
      } catch (error) {
        return { ok: false, message: String(error.stderr ?? error.message) };
      }
    },
  };
}

function inventory(extraRows = {}) {
  const rows = {
    "public.profiles": [A],
    "public.athlete_profiles": [A],
    "public.sessions": [SESSION_A],
    "public.rep_captures": [CAPTURE_A],
    "public.pose_frames": [FRAME_A],
    "public.music_tracks": [TRACK_A],
    "vanta_identity.clerk_links": [A],
    "vanta_identity.role_grants": [`${A}:athlete`],
    ...extraRows,
  };
  return {
    issuer: PRODUCTION_ISSUER,
    subjects: [SUBJECT_A],
    profileIds: [A],
    rows,
    storage: [
      { bucket: "rep-videos", name: KEY_A1 },
      { bucket: "rep-videos", name: KEY_A2 },
    ],
  };
}

async function fingerprint(db) {
  const [row] = await db.query(`select
    (select count(*) from public.profiles where id = '${A}') as a_profile,
    (select count(*) from public.profiles where id = '${B}') as b_profile,
    (select count(*) from public.sessions where id = '${SESSION_B}') as b_session,
    (select count(*) from public.rep_captures where id = '${CAPTURE_B}') as b_capture,
    (select count(*) from public.pose_frames where id = '${FRAME_B}') as b_frame,
    (select count(*) from public.music_tracks where id = '${TRACK_B}') as b_track,
    (select count(*) from public.music_tracks where id = '${PRESET}') as preset,
    (select count(*) from vanta_identity.clerk_links where profile_id = '${B}') as b_link,
    (select count(*) from storage.objects where name = '${KEY_B}') as b_object,
    (select count(*) from storage.objects where name = '${KEY_ORPHAN}') as orphan,
    (select count(*) from public.movement_profiles) as catalog,
    (select count(*) from vanta_identity.allowed_issuers) as issuers,
    (select count(*) from auth.users) as auth_users,
    (select count(*) from supabase_migrations.schema_migrations) as migrations,
    (select count(*) from pg_roles where rolname = 'canary_reader') as roles,
    (select count(*) from pg_policies where policyname = 'profiles_select') as policies`);
  return row;
}

test("canary cleanup cannot call the full reset or unscoped auth deletion", () => {
  assert.equal(canaryCleanupCallsFullReset(), false);
  const source = readFileSync(fileURLToPath(new URL("./clean-slate-reset.mjs", import.meta.url)), "utf8");
  const canary = source.indexOf('args.mode === "canary-dry-run"');
  const returned = source.indexOf("return;", canary);
  const wipe = source.indexOf("await removeStorage");
  assert.ok(canary > 0 && returned > canary && wipe > returned);
  const branch = source.slice(canary, returned);
  assert.equal(branch.includes("removeAuthUsers"), false);
  assert.equal(branch.includes("resetBlock"), false);
  assert.equal(branch.includes("removeStorage"), false);
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL("./clean-slate-reset.mjs", import.meta.url)), "--target", "local", "--mode", "canary-cleanup"], {
    encoding: "utf8",
  });
  assert.equal(cli.status, 2);
  assert.match(cli.stdout, /canary inventory is required/);
  assert.equal(uncoveredForeignKeys([{ child: "public.pose_frames", column: "rep_capture_id", parent: "public.rep_captures" }]).length, 0);
  assert.equal(uncoveredForeignKeys([{ child: "public.pose_frames", column: "surprise_id", parent: "public.rep_captures" }]).length, 1);
});

test("scoped canary cleanup on a disposable database", async () => {
  execFileSync("C:\\Program Files\\PostgreSQL\\18\\bin\\pg_isready.exe", ["-h", "127.0.0.1", "-p", "5434", "-U", "vanta_canary"], { encoding: "utf8" });
  psql("postgres", "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'canary_proof' and pid <> pg_backend_pid();");
  psql("postgres", "drop database if exists canary_proof;");
  psql("postgres", "create database canary_proof;");
  psql("canary_proof", `
    create schema vanta_identity;
    create schema storage;
    create schema supabase_migrations;
    create schema auth;
    create table supabase_migrations.schema_migrations (version text primary key);
    insert into supabase_migrations.schema_migrations values ('20261105194917');
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${AUTH_B}');
    create table public.profiles (id uuid primary key);
    create table public.athlete_profiles (id uuid primary key references public.profiles(id));
    create table public.sessions (
      id uuid primary key,
      athlete_id uuid references public.athlete_profiles(id),
      coach_id uuid,
      team_id uuid,
      mission_id uuid
    );
    create table public.rep_captures (
      id uuid primary key,
      athlete_id uuid references public.athlete_profiles(id),
      session_id uuid references public.sessions(id),
      challenge_attempt_id uuid
    );
    create table public.pose_frames (
      id uuid primary key,
      rep_capture_id uuid references public.rep_captures(id)
    );
    create table public.music_tracks (
      id uuid primary key,
      created_by uuid references public.profiles(id),
      is_app_preset boolean not null default false
    );
    create table vanta_identity.clerk_links (
      issuer text not null,
      clerk_sub text not null,
      profile_id uuid not null references public.profiles(id),
      primary key (issuer, clerk_sub)
    );
    create table vanta_identity.role_grants (
      profile_id uuid not null references public.profiles(id),
      role text not null check (role in ('athlete', 'coach', 'administrator')),
      primary key (profile_id, role)
    );
    create table vanta_identity.allowed_issuers (issuer text primary key);
    insert into vanta_identity.allowed_issuers values ('${PRODUCTION_ISSUER}');
    create table public.movement_profiles (id text primary key);
    insert into public.movement_profiles values ('squat');
    create table storage.buckets (id text primary key);
    insert into storage.buckets values ('rep-videos');
    create table storage.objects (id uuid primary key, bucket_id text references storage.buckets(id), name text not null);
    insert into public.profiles values ('${A}'), ('${B}');
    insert into public.athlete_profiles values ('${A}'), ('${B}');
    insert into public.sessions values ('${SESSION_A}', '${A}', null, null, null), ('${SESSION_B}', '${B}', null, null, null);
    insert into public.rep_captures values ('${CAPTURE_A}', '${A}', '${SESSION_A}'), ('${CAPTURE_B}', '${B}', '${SESSION_B}');
    insert into public.pose_frames values ('${FRAME_A}', '${CAPTURE_A}'), ('${FRAME_B}', '${CAPTURE_B}');
    insert into public.music_tracks values
      ('${TRACK_A}', '${A}', false),
      ('${TRACK_B}', '${B}', false),
      ('${PRESET}', null, true);
    insert into vanta_identity.clerk_links values
      ('${PRODUCTION_ISSUER}', '${SUBJECT_A}', '${A}'),
      ('${PRODUCTION_ISSUER}', '${SUBJECT_B}', '${B}');
    insert into vanta_identity.role_grants values ('${A}', 'athlete'), ('${B}', 'athlete');
    insert into storage.objects values
      ('${FRAME_A}', 'rep-videos', '${KEY_A1}'),
      ('${FRAME_B}', 'rep-videos', '${KEY_A2}'),
      ('${CAPTURE_B}', 'rep-videos', '${KEY_B}'),
      ('${ORPHAN}', 'rep-videos', '${KEY_ORPHAN}');
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'canary_reader') then
        create role canary_reader;
      end if;
    end $$;
    alter table public.profiles enable row level security;
    create policy profiles_select on public.profiles for select to canary_reader using (true);
  `);

  const db = database();
  const { loadCanaryState } = await import("./canary-cleanup.mjs");
  const before = await fingerprint(db);
  const state = await loadCanaryState(db);

  const malformed = planCanaryCleanup({ inventory: { issuer: PRODUCTION_ISSUER, subjects: ["none"], profileIds: [A], rows: {}, storage: [] }, ...state });
  assert.equal(malformed.ok, false);
  const missing = planCanaryCleanup({
    inventory: inventory({ "vanta_identity.clerk_links": [A] }),
    ...state,
    links: state.links.map((link) => (link.clerk_sub === SUBJECT_A ? { ...link, clerk_sub: "user_Missing999" } : link)),
  });
  assert.equal(missing.ok, false);
  await assert.rejects(() => applyCanaryPlan(db, missing, async () => { throw new Error("remover called"); }));

  psql("canary_proof", `insert into public.pose_frames values ('${EXTRA_FRAME}', '${CAPTURE_A}');`);
  const expandedState = await loadCanaryState(db);
  const expanded = planCanaryCleanup({ inventory: inventory(), ...expandedState });
  assert.equal(expanded.ok, false);
  assert.match(expanded.reason, /scope expanded|not owned|unproved|blocking/);
  const stillThere = await db.query(`select id from public.pose_frames where id = '${EXTRA_FRAME}'`);
  assert.equal(stillThere.length, 1);
  psql("canary_proof", `delete from public.pose_frames where id = '${EXTRA_FRAME}';`);
  assert.deepEqual(await fingerprint(db), before);

  const plan = planCanaryCleanup({ inventory: inventory(), ...(await loadCanaryState(db)) });
  assert.equal(plan.ok, true, plan.reason);
  assert.equal(plan.deletions.storage.some((item) => item.name === KEY_B || item.name === KEY_ORPHAN), false);
  assert.equal(plan.manifest.storage.length, 2);
  const dry = JSON.stringify(plan.manifest);
  assert.equal(dry.includes("@"), false);
  assert.deepEqual(await fingerprint(db), before);

  let removed = [];
  const first = await applyCanaryPlan(db, plan, async (object) => {
    removed.push(object.name);
    if (object.name === KEY_A2) throw new Error("injected storage failure");
    await db.run(`delete from storage.objects where bucket_id = '${object.bucket}' and name = '${object.name}'`);
  });
  assert.equal(first.ok, false);
  assert.deepEqual(removed, [KEY_A1, KEY_A2]);
  assert.equal((await db.query(`select id from public.profiles where id = '${A}'`)).length, 1);
  assert.equal(Number((await fingerprint(db)).b_profile), 1);

  const plan2 = planCanaryCleanup({ inventory: inventory(), ...(await loadCanaryState(db)) });
  assert.equal(plan2.ok, true, plan2.reason);
  assert.deepEqual(plan2.deletions.storage.map((item) => item.name), [KEY_A2]);
  let sawFrameDelete = false;
  const failingDb = {
    query: db.query.bind(db),
    async run(sql) {
      assert.equal(sql.includes("auth.users"), false);
      assert.equal(sql.includes(B), false);
      if (!sawFrameDelete && sql.includes("public.pose_frames")) {
        sawFrameDelete = true;
        return { ok: false, message: "injected row failure" };
      }
      return db.run(sql);
    },
  };
  const second = await applyCanaryPlan(failingDb, plan2, async (object) => {
    assert.equal(object.name, KEY_A2);
    await db.run(`delete from storage.objects where bucket_id = '${object.bucket}' and name = '${object.name}'`);
  });
  assert.equal(second.ok, false);
  assert.equal((await db.query(`select id from public.pose_frames where id = '${FRAME_A}'`)).length, 1);

  const plan3 = planCanaryCleanup({ inventory: inventory(), ...(await loadCanaryState(db)) });
  assert.equal(plan3.ok, true, plan3.reason);
  assert.equal(plan3.deletions.storage.length, 0);
  for (const ids of Object.values(plan3.deletions.rows)) assert.equal(ids.some((id) => id.includes(B)), false);
  const statements = [];
  const recording = {
    query: db.query.bind(db),
    async run(sql) {
      statements.push(sql);
      assert.equal(sql.includes("auth.users"), false);
      assert.equal(sql.includes(B), false);
      assert.equal(sql.includes(KEY_ORPHAN), false);
      return db.run(sql);
    },
  };
  const third = await applyCanaryPlan(recording, plan3, async () => { throw new Error("no storage remained"); });
  assert.equal(third.ok, true);
  assert.equal(statements.length > 0, true);

  const after = await fingerprint(db);
  for (const [key, expected] of Object.entries({
    a_profile: 0, b_profile: 1, b_session: 1, b_capture: 1, b_frame: 1, b_track: 1, b_link: 1,
    preset: 1, b_object: 1, orphan: 1, catalog: 1, issuers: 1, auth_users: 1, migrations: 1, roles: 1, policies: 1,
  })) assert.equal(Number(after[key]), expected, key);
  const retry = planCanaryCleanup({ inventory: inventory(), ...(await loadCanaryState(db)) });
  assert.equal(retry.ok, true, retry.reason);
  assert.equal(Object.values(retry.deletions.rows).every((ids) => ids.length === 0), true);
  assert.equal(retry.deletions.storage.length, 0);
});
