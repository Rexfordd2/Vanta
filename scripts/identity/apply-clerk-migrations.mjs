/**
 * Guarded application of the three Clerk migrations.
 *
 *   node scripts/identity/apply-clerk-migrations.mjs --target production --mode dry-run --sha <sha>
 *   node scripts/identity/apply-clerk-migrations.mjs --target production --mode apply --sha <sha>
 *   node scripts/identity/apply-clerk-migrations.mjs --target local --mode apply
 *
 * Production connects through the Supabase CLI temporary login role for the linked project, so no
 * database password is handled. It refuses unless the linked ref is puwjpnmlfwaxtrjtxxsj, the approved
 * SHA is checked out, the approval phrase matches, the Data API is frozen, the dataset is verified
 * clean, and the CLI dry run lists exactly the three Clerk migrations.
 */
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  approvedFrozenTarget,
  backend,
  BUCKETS,
  census,
  DELETE_ORDER,
  POST_MIGRATION_HEAD,
  PRE_MIGRATION_HEAD,
  PRODUCTION_REF,
  stop,
} from "./clean-slate-reset.mjs";

export const CLERK_MIGRATIONS = [
  "20261105163538_clerk_application_identity.sql",
  "20261105192723_clerk_profile_email_sync.sql",
  "20261105194917_clerk_session_expiry.sql",
];

const LOCAL_DB_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export function listedMigrations(output) {
  return [...new Set([...String(output).matchAll(/\b(\d{14}_[a-z0-9_]+\.sql)\b/g)].map((match) => match[1]))];
}

export function isExactlyClerkMigrations(list) {
  return list.length === CLERK_MIGRATIONS.length && list.every((name, index) => name === CLERK_MIGRATIONS[index]);
}

export const POSTCHECK_QUERY = `select
  (select count(*) from pg_policies where (coalesce(qual,'') || coalesce(with_check,'')) ~ 'auth\\.uid\\(\\)') as auth_uid_policies,
  (select count(*) from pg_policies where schemaname = 'storage' and (coalesce(qual,'') || coalesce(with_check,'')) ~ 'profile_id') as storage_identity_policies,
  (select count(*) from pg_trigger where not tgisinternal and tgname in ('protect_profile_role','protect_team_owner','prevent_team_coaches_membership_mutation')) as role_lock_triggers,
  (select count(*) from pg_trigger where not tgisinternal and tgenabled in ('O', 'A') and tgfoid = 'storage.protect_delete()'::regprocedure and ((tgrelid = 'storage.objects'::regclass and tgname = 'protect_objects_delete') or (tgrelid = 'storage.buckets'::regclass and tgname = 'protect_buckets_delete'))) as storage_delete_guards,
  (select count(*) from storage.buckets where public) as public_buckets`;

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index].startsWith("--")) args[argv[index].slice(2)] = argv[index + 1];
  }
  return args;
}

function cliPush(target, dryRun) {
  const connection = target === "local" ? ["--db-url", LOCAL_DB_URL] : ["--linked"];
  const flags = dryRun ? ["--dry-run"] : ["--yes"];
  const result = spawnSync("supabase", ["db", "push", ...connection, ...flags], { encoding: "utf8", shell: process.platform === "win32" });
  return { ok: result.status === 0, output: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}

function cleanDatasetProblems(state) {
  const problems = [];
  if (state.migration_head !== PRE_MIGRATION_HEAD || state.identity_schema) problems.push("migration state is not the pre-cutover head");
  if (state.auth_users !== 0) problems.push(`auth.users=${state.auth_users}`);
  for (const name of DELETE_ORDER) if ((state.tables[name] ?? 0) !== 0) problems.push(`${name}=${state.tables[name]}`);
  for (const bucket of BUCKETS) if (Number(state.storage[bucket] ?? 0) !== 0) problems.push(`storage ${bucket}=${state.storage[bucket]}`);
  return problems;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!["local", "production"].includes(args.target)) stop("target must be local or production");
  if (!["dry-run", "apply"].includes(args.mode)) stop("mode must be dry-run or apply");
  const db = backend(args.target);

  if (args.target === "production") {
    const linked = readFileSync("supabase/.temp/project-ref", "utf8").trim();
    if (linked !== PRODUCTION_REF) stop("linked project is not the Vanta production project");
    await approvedFrozenTarget(db, args);
  }

  const before = await census(db);
  const problems = cleanDatasetProblems(before);
  if (problems.length) stop(`dataset is not verified clean: ${problems.slice(0, 5).join(", ")}`);

  const dry = cliPush(args.target, true);
  const listed = listedMigrations(dry.output);
  console.log(JSON.stringify({ target: args.target, phase: "dry-run", pending: listed }));
  if (!dry.ok) stop("dry run failed");
  if (!isExactlyClerkMigrations(listed)) stop("dry run does not list exactly the three Clerk migrations");
  if (args.mode === "dry-run") return;

  const push = cliPush(args.target, false);
  if (!push.ok) stop(`push failed: ${push.output.split(/\r?\n/).filter((line) => /error/i.test(line)).slice(0, 3).join(" | ")}`);

  const after = await census(db);
  const checks = (await db.query(POSTCHECK_QUERY))[0];
  const summary = {
    migration_head: after.migration_head,
    identity_schema: after.identity_schema,
    allowed_issuers: after.tables["vanta_identity.allowed_issuers"] ?? null,
    auth_uid_policies: Number(checks.auth_uid_policies),
    storage_identity_policies: Number(checks.storage_identity_policies),
    role_lock_triggers: Number(checks.role_lock_triggers),
    storage_delete_guards: Number(checks.storage_delete_guards),
    public_buckets: Number(checks.public_buckets),
  };
  console.log(JSON.stringify({ target: args.target, phase: "after", ...summary }));
  const failed =
    summary.migration_head !== POST_MIGRATION_HEAD ||
    !summary.identity_schema ||
    summary.auth_uid_policies !== 0 ||
    summary.storage_identity_policies === 0 ||
    summary.role_lock_triggers !== 3 ||
    summary.storage_delete_guards !== 2 ||
    summary.public_buckets !== 0;
  if (failed) stop("post-migration verification failed");
  console.log("VERIFIED Clerk schema");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.log(`STOP ${error.message}`);
    process.exit(2);
  });
}

