/**
 * Vanta clean-slate reset.
 *
 *   --mode census    read-only aggregate counts (default)
 *   --mode rehearse  runs the ordered row deletes inside one transaction and always rolls back
 *   --mode execute   Storage API removal, ordered row deletes, Auth Admin API user removal, verification
 *   --mode canary-dry-run / canary-cleanup
 *                    deletes one inventoried canary run; never the full reset or auth.users
 *
 * Targets: local (docker supabase_db_vanta), preview (nbwzzvqxrfsmoyzpkzua), production (puwjpnmlfwaxtrjtxxsj).
 * Production execute requires the founder approval phrase, the approved SHA at HEAD, an active
 * Data API freeze, the pre-migration schema, and a live recount that matches the approved manifest.
 * This script never calls Clerk and never touches another Supabase project.
 */
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

export const PRODUCTION_REF = "puwjpnmlfwaxtrjtxxsj";
export const PREVIEW_REF = "nbwzzvqxrfsmoyzpkzua";
const DENIED_REFS = ["lmcngclletjzukksyszp", "duuvyyvfqbzozuhzlbek", "juyggnkcwfwdbhguzdgn"];
export const PRE_MIGRATION_HEAD = "20261104173740";
export const POST_MIGRATION_HEAD = "20261105194917";
export const BUCKETS = ["rep-videos", "rep-thumbnails", "music-tracks"];

/** Leaf-first. Each parent is deleted after every child that references it. */
export const DELETE_ORDER = [
  "public.recommended_cues",
  "public.detected_faults",
  "public.metric_scores",
  "public.coach_comments",
  "public.coach_reviews",
  "public.pose_frames",
  "public.arena_event_flags",
  "public.arena_event_actions",
  "public.arena_event_members",
  "public.arena_match_results",
  "public.arena_match_players",
  "public.arena_invites",
  "public.arena_room_members",
  "public.arena_crew_members",
  "public.arena_achievements",
  "public.achievements",
  "public.arena_events",
  "public.arena_rooms",
  "public.arena_matches",
  "public.arena_crews",
  "public.arena_code_attempts",
  "public.challenge_attempts",
  "public.rep_analyses",
  "public.rep_captures",
  "public.session_scores",
  "public.trend_scores",
  "public.sessions",
  "public.missions",
  "public.team_athletes",
  "public.team_coaches",
  "public.teams",
  "public.enrollment_invitations",
  "public.privacy_requests",
  "public.billing_customers",
  "public.athlete_profiles",
  "public.coach_profiles",
  "public.music_tracks",
  "public.analytics_events",
  "public.auth_abuse_limits",
  "public.beta_leads",
  "public.spotify_track_bpm_cache",
  "vanta_identity.role_grants",
  "vanta_identity.clerk_links",
  "public.profiles",
];

/** Catalog and configuration rows that must survive unchanged. */
export const KEEP = [
  "public.movement_profiles",
  "public.fault_definitions",
  "public.cue_definitions",
  "public.scoring_models",
  "public.arena_seasons",
  "public.music_bank_tracks",
  "vanta_identity.allowed_issuers",
];

/** Rows matching the filter are removed. App presets seeded by migrations stay. */
export const ROW_FILTERS = {
  "public.music_tracks": "not (coalesce(is_app_preset, false) and created_by is null)",
};

/** A nonzero count here needs a founder decision before any delete. */
export const MUST_BE_EMPTY_BEFORE = [
  "public.privacy_requests",
  "public.billing_customers",
  "public.beta_leads",
  "public.arena_events",
  "public.arena_matches",
  "public.arena_rooms",
  "public.arena_crews",
  "public.arena_match_results",
];

/** Telemetry that may move between the approved recount and the freeze. */
const DRIFT_ALLOWED = ["public.analytics_events", "public.auth_abuse_limits"];

export function approvalPhrase(sha) {
  return `APPROVE VANTA CLEAN-SLATE CUTOVER ${PRODUCTION_REF} ${sha}`;
}

function filterFor(name) {
  return ROW_FILTERS[name] ?? "true";
}

export function resetBlock({ rehearse }) {
  const list = DELETE_ORDER.map((name) => `'${name}'`).join(", ");
  const filters = DELETE_ORDER.map((name) => `'${filterFor(name).replace(/'/g, "''")}'`).join(", ");
  return `
do $reset$
declare
  tables text[] := array[${list}]::text[];
  filters text[] := array[${filters}]::text[];
  i int;
  n bigint;
  report jsonb := '{}'::jsonb;
begin
  for i in 1 .. array_length(tables, 1) loop
    if to_regclass(tables[i]) is not null then
      execute format('delete from %s where %s', tables[i], filters[i]);
      get diagnostics n = row_count;
      report := report || jsonb_build_object(tables[i], n);
    end if;
  end loop;
  for i in 1 .. array_length(tables, 1) loop
    if to_regclass(tables[i]) is not null then
      execute format('select count(*) from %s where %s', tables[i], filters[i]) into n;
      if n <> 0 then
        raise exception 'reset-incomplete %', tables[i];
      end if;
    end if;
  end loop;
  ${rehearse ? "raise exception 'rehearsal-rollback %', report::text;" : "raise notice 'reset-committed %', report::text;"}
end
$reset$;`;
}

function countsQuery(tables) {
  const list = tables.map((name) => `'${name}'`).join(", ");
  const filters = tables.map((name) => `'${filterFor(name).replace(/'/g, "''")}'`).join(", ");
  return `select t.name,
    (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s where %s', t.name, t.filter), false, true, '')))[1]::text::bigint as n
  from unnest(array[${list}]::text[], array[${filters}]::text[]) as t(name, filter)
  where to_regclass(t.name) is not null`;
}

const EXTRAS_QUERY = `select
  (select count(*) from auth.users) as auth_users,
  (select max(version) from supabase_migrations.schema_migrations) as migration_head,
  (to_regnamespace('vanta_identity') is not null) as identity_schema,
  (select json_object_agg(b.id, (select count(*) from storage.objects o where o.bucket_id = b.id))
     from storage.buckets b) as storage,
  (select count(*) from storage.buckets where public) as public_buckets,
  (select count(*) from public.music_tracks where coalesce(is_app_preset, false) and created_by is null) as music_presets`;

function parseArgs(argv) {
  const args = { mode: "census" };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key.startsWith("--")) args[key.slice(2)] = argv[index + 1];
  }
  return args;
}

export function backend(target) {
  if (target === "local") {
    return {
      async query(sql) {
        const output = execFileSync(
          "docker",
          ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"],
          { input: `select coalesce(json_agg(r), '[]'::json) from (${sql}) r;`, encoding: "utf8" },
        );
        return JSON.parse(output.trim() || "[]");
      },
      async run(sql) {
        try {
          const stdout = execFileSync(
            "docker",
            ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
            { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
          );
          return { ok: true, message: stdout };
        } catch (error) {
          return { ok: false, message: String(error.stderr ?? error.message) };
        }
      },
    };
  }
  const ref = target === "production" ? PRODUCTION_REF : target === "preview" ? PREVIEW_REF : null;
  if (!ref || DENIED_REFS.includes(ref)) throw new Error("target refused");
  const token = process.env.SUPABASE_ACCESS_TOKEN ?? "";
  if (!token.startsWith("sbp_")) throw new Error("SUPABASE_ACCESS_TOKEN is required");
  const post = async (sql) => {
    const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: sql }),
    });
    const text = await response.text();
    return { ok: response.ok, text };
  };
  return {
    ref,
    token,
    async query(sql) {
      const result = await post(sql);
      if (!result.ok) throw new Error(`query failed: ${result.text.slice(0, 300)}`);
      return JSON.parse(result.text || "[]");
    },
    async run(sql) {
      const result = await post(sql);
      let message = result.text;
      try {
        message = JSON.parse(result.text)?.message ?? result.text;
      } catch {
        message = result.text;
      }
      return { ok: result.ok, message: String(message) };
    },
  };
}

export async function census(db) {
  const rows = await db.query(countsQuery([...DELETE_ORDER, ...KEEP]));
  const extras = (await db.query(EXTRAS_QUERY))[0];
  return {
    tables: Object.fromEntries(rows.map((row) => [row.name, Number(row.n)])),
    auth_users: Number(extras.auth_users),
    migration_head: extras.migration_head,
    identity_schema: extras.identity_schema === true || extras.identity_schema === "t",
    storage: extras.storage ?? {},
    public_buckets: Number(extras.public_buckets),
    music_presets: Number(extras.music_presets),
  };
}

export async function managementGet(token, path) {
  const response = await fetch(`https://api.supabase.com${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`management GET ${path} returned ${response.status}`);
  return response.json();
}

async function serviceClient(target, db) {
  if (target === "local") {
    const output = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8" });
    const env = Object.fromEntries(
      output
        .split(/\r?\n/)
        .filter((line) => line.includes("="))
        .map((line) => {
          const index = line.indexOf("=");
          return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
        }),
    );
    return createClient(env.API_URL, env.SECRET_KEY || env.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  const keys = await managementGet(db.token, `/v1/projects/${db.ref}/api-keys?reveal=true`);
  const service =
    keys.find((item) => item.type === "secret")?.api_key ?? keys.find((item) => item.name === "service_role")?.api_key;
  if (!service) throw new Error("service role key unavailable");
  return createClient(`https://${db.ref}.supabase.co`, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function stop(message) {
  console.log(`STOP ${message}`);
  process.exit(2);
}

export async function approvedFrozenTarget(db, args) {
  const sha = args.sha ?? "";
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/.test(sha) || head !== sha) stop("approved SHA is not checked out");
  if (process.env.VANTA_CUTOVER_APPROVAL !== approvalPhrase(sha)) stop("founder approval phrase missing or different");
  const project = await managementGet(db.token, `/v1/projects/${db.ref}`);
  if (project.name !== "Vanta" || project.status !== "ACTIVE_HEALTHY") stop("target project identity changed");
  const { assertProductionFreezeReady, authFreezeFields, readLocalCapture, FREEZE_STATUS_SQL, truthy } = await import("./legacy-write-freeze.mjs");
  const rest = await managementGet(db.token, `/v1/projects/${db.ref}/postgrest`);
  const auth = await managementGet(db.token, `/v1/projects/${db.ref}/config/auth`);
  const legacy = await managementGet(db.token, `/v1/projects/${db.ref}/api-keys/legacy`);
  const status = (await db.query(FREEZE_STATUS_SQL))[0] ?? {};
  const capture = await readLocalCapture((sql) => db.query(sql));
  try {
    assertProductionFreezeReady({
      dbSchema: rest.db_schema,
      auth: authFreezeFields(auth),
      legacyKeysEnabled: legacy.enabled === true,
      freezeTriggerInstalled: truthy(status.freeze_trigger),
      serviceRoleInsertsRemain: truthy(status.service_role_inserts),
      storageWritePoliciesRemain: truthy(status.storage_write_policies),
      storageDeleteReachesTrigger: truthy(status.storage_delete_policy) && truthy(status.freeze_trigger),
      privilegedJobsRemain: capture.cronState === "jobs" || capture.hookState === "enabled",
    });
  } catch (error) {
    stop(error.message);
  }
}

export function canarySubjects(value) {
  if (String(value ?? "").trim() === "none") return [];
  const subjects = String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (subjects.length === 0 || subjects.some((item) => !/^user_[A-Za-z0-9]+$/.test(item))) return null;
  return subjects;
}

async function productionGates(db, args, before) {
  await approvedFrozenTarget(db, args);
  if (before.migration_head !== PRE_MIGRATION_HEAD || before.identity_schema) stop("migration state is not the approved pre-cutover state");
  if (!args.manifest) stop("approved manifest file is required");
  const manifest = JSON.parse(readFileSync(args.manifest, "utf8"));
  if (manifest.project !== db.ref) stop("manifest is for a different project");
  for (const name of DELETE_ORDER) {
    if (DRIFT_ALLOWED.includes(name)) continue;
    if ((before.tables[name] ?? 0) !== (manifest.tables?.[name] ?? 0)) stop(`recount differs for ${name}`);
  }
  for (const [name, expected] of Object.entries(manifest.keep ?? {})) {
    const actual = name === "public.music_tracks app presets" ? before.music_presets : before.tables[name];
    if (actual !== expected) stop(`preserved count differs for ${name}`);
  }
  if (before.auth_users !== manifest.auth_users) stop("recount differs for auth.users");
  for (const bucket of BUCKETS) {
    if (Number(before.storage[bucket] ?? 0) !== Number(manifest.storage?.[bucket] ?? 0)) stop(`recount differs for ${bucket}`);
  }
}

async function removeStorage(client, db, buckets = BUCKETS) {
  for (const bucket of buckets) {
    for (let round = 0; round < 50; round += 1) {
      const rows = await db.query(`select name from storage.objects where bucket_id = '${bucket}' limit 100`);
      if (rows.length === 0) break;
      const { error } = await client.storage.from(bucket).remove(rows.map((row) => row.name));
      if (error) stop(`storage removal failed in ${bucket}`);
    }
  }
}

async function removeAuthUsers(client, db, onlyIds = null) {
  const scope = onlyIds ? ` where id in (${onlyIds.map((id) => `'${id}'`).join(", ")})` : "";
  for (let round = 0; round < 50; round += 1) {
    const rows = await db.query(`select id from auth.users${scope} limit 100`);
    if (rows.length === 0) return;
    for (const row of rows) {
      const { error } = await client.auth.admin.deleteUser(row.id);
      if (error) stop("auth user removal failed");
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const target = args.target;
  if (!["local", "preview", "production"].includes(target)) stop("unknown target");
  if (args.mode === "canary-dry-run" || args.mode === "canary-cleanup") {
    const { runCanaryCleanup } = await import("./canary-cleanup.mjs");
    const db = backend(target);
    let storageRemover;
    if (target === "production" && args.mode === "canary-cleanup") {
      const client = await serviceClient(target, db);
      storageRemover = async (object) => {
        if (!BUCKETS.includes(object.bucket) || !String(object.name).includes("/")) throw new Error("storage key refused");
        const { error } = await client.storage.from(object.bucket).remove([object.name]);
        if (error) throw new Error("storage delete failed");
      };
    }
    await runCanaryCleanup(db, { ...args, target }, storageRemover);
    return;
  }
  const db = backend(target);
  const before = await census(db);
  for (const name of MUST_BE_EMPTY_BEFORE) {
    if ((before.tables[name] ?? 0) !== 0) stop(`${name} is not empty`);
  }
  if (before.public_buckets !== 0) stop("a public bucket exists");
  console.log(JSON.stringify({ target, phase: "before", ...before }));

  if (args.mode === "census") return;

  if (args.mode === "rehearse") {
    if (target === "production") stop("rehearse is for disposable targets");
    const result = await db.run(resetBlock({ rehearse: true }));
    const report = result.message.match(/rehearsal-rollback (\{.*?\})/)?.[1] ?? null;
    if (!report) stop(`rehearsal did not reach rollback: ${result.message.slice(0, 300)}`);
    const after = await census(db);
    const unchanged =
      JSON.stringify(after.tables) === JSON.stringify(before.tables) && after.music_presets === before.music_presets;
    console.log(JSON.stringify({ target, phase: "rehearsal", deleted_inside_transaction: JSON.parse(report), rolled_back: unchanged }));
    if (!unchanged) stop("rehearsal changed counts");
    return;
  }

  if (args.mode === "rehearse-apis") {
    if (target !== "preview") stop("API rehearsal runs on the preview only");
    const client = await serviceClient(target, db);
    const bucket = "reset-rehearsal";
    await client.storage.createBucket(bucket, { public: false });
    const created = [];
    for (const name of ["rehearsal-a", "rehearsal-b"]) {
      const { data, error } = await client.auth.admin.createUser({
        email: `${name}-${Date.now()}@rehearsal.invalid`,
        email_confirm: true,
      });
      if (error) stop(`rehearsal user was not created: ${error.message}`);
      created.push(data.user.id);
      const upload = await client.storage
        .from(bucket)
        .upload(`${data.user.id}/clip.mp4`, new Blob([new Uint8Array(64)]), { contentType: "video/mp4" });
      if (upload.error) stop(`rehearsal object was not uploaded: ${upload.error.message}`);
    }
    const seeded = await db.query(
      `select (select count(*) from storage.objects where bucket_id = '${bucket}') as objects,
        (select count(*) from auth.users where id in (${created.map((id) => `'${id}'`).join(", ")})) as users`,
    );
    await removeStorage(client, db, [bucket]);
    await removeAuthUsers(client, db, created);
    const left = await db.query(
      `select (select count(*) from storage.objects where bucket_id = '${bucket}') as objects,
        (select count(*) from auth.users where id in (${created.map((id) => `'${id}'`).join(", ")})) as users`,
    );
    await client.storage.deleteBucket(bucket);
    const after = await census(db);
    const acceptanceKept = JSON.stringify(after.storage) === JSON.stringify(before.storage) && after.auth_users === before.auth_users;
    console.log(JSON.stringify({ target, phase: "api-rehearsal", seeded: seeded[0], left: left[0], acceptance_data_unchanged: acceptanceKept }));
    if (Number(left[0].objects) !== 0 || Number(left[0].users) !== 0 || !acceptanceKept) stop("API rehearsal left data behind");
    return;
  }

  if (args.mode !== "execute") stop("unknown mode");
  if (target === "preview") stop("preview keeps acceptance evidence");
  if (target === "production") await productionGates(db, args, before);

  const client = await serviceClient(target, db);
  await removeStorage(client, db);
  const result = await db.run(resetBlock({ rehearse: false }));
  if (!result.ok) stop(`row reset failed: ${result.message.slice(0, 300)}`);
  await removeAuthUsers(client, db);

  const after = await census(db);
  const leftovers = DELETE_ORDER.filter((name) => (after.tables[name] ?? 0) !== 0);
  const storageLeft = BUCKETS.filter((bucket) => Number(after.storage[bucket] ?? 0) !== 0);
  const keepChanged = KEEP.filter((name) => after.tables[name] !== before.tables[name]);
  if (after.music_presets !== before.music_presets) keepChanged.push("music_tracks app presets");
  console.log(JSON.stringify({ target, phase: "after", ...after }));
  if (leftovers.length || storageLeft.length || after.auth_users !== 0 || keepChanged.length) {
    stop(`verification failed rows=${leftovers.join(",")} storage=${storageLeft.join(",")} auth=${after.auth_users} keep=${keepChanged.join(",")}`);
  }
  console.log("VERIFIED clean dataset");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.log(`STOP ${error.message}`);
    process.exit(2);
  });
}

