#!/usr/bin/env node
/**
 * Lightweight RLS expectation check — documents required private-bucket +
 * privacy_requests policies. Live DB smoke remains scripts in docs/RLS_AND_DATA_ACCESS_SMOKE.md.
 */
import fs from "node:fs";
import path from "node:path";

const migration = path.join(
  process.cwd(),
  "supabase/migrations/20260730182034_trust_privacy_youth_safeguards.sql"
);
const text = fs.readFileSync(migration, "utf8");

const required = [
  "privacy_requests",
  "enable row level security",
  "privacy_requests_select_own",
  "privacy_requests_insert_own",
];

const missing = required.filter((s) => !text.toLowerCase().includes(s.toLowerCase()));
if (missing.length) {
  console.error("rls-check: migration missing:", missing);
  process.exit(1);
}

const storageHardening = path.join(
  process.cwd(),
  "supabase/migrations/20260513130000_rep_video_rls_storage_hardening.sql"
);
if (!fs.existsSync(storageHardening)) {
  console.error("rls-check: missing storage hardening migration");
  process.exit(1);
}

const rosterIsolation = path.join(
  process.cwd(),
  "supabase/migrations/20260802185913_enforce_invitation_bound_athlete_roster_links.sql"
);
if (!fs.existsSync(rosterIsolation)) {
  console.error("rls-check: missing roster isolation migration");
  process.exit(1);
}
const rosterText = fs.readFileSync(rosterIsolation, "utf8");
const rosterRequired = [
  'drop policy if exists "team_athletes_insert_team_coach"',
  "prevent_team_athletes_identity_mutation",
];
const rosterMissing = rosterRequired.filter(
  (s) => !rosterText.toLowerCase().includes(s.toLowerCase())
);
if (rosterMissing.length) {
  console.error("rls-check: roster isolation migration missing:", rosterMissing);
  process.exit(1);
}
if (/create policy "team_athletes_insert_team_coach"/i.test(rosterText)) {
  console.error("rls-check: vulnerable coach INSERT policy must not be recreated");
  process.exit(1);
}

const finalizeEnrollment = path.join(
  process.cwd(),
  "supabase/migrations/20260802200138_finalize_enrollment_invitation_acceptance.sql"
);
if (!fs.existsSync(finalizeEnrollment)) {
  console.error("rls-check: missing finalize enrollment migration");
  process.exit(1);
}
const finalizeText = fs.readFileSync(finalizeEnrollment, "utf8");
const finalizeRequired = [
  "finalize_enrollment_invitation_acceptance",
  "security definer",
  "set search_path = public",
  "for update",
];
const finalizeMissing = finalizeRequired.filter(
  (s) => !finalizeText.toLowerCase().includes(s.toLowerCase())
);
if (finalizeMissing.length) {
  console.error("rls-check: finalize enrollment migration missing:", finalizeMissing);
  process.exit(1);
}
if (/create policy "team_athletes_insert_team_coach"/i.test(finalizeText)) {
  console.error("rls-check: finalize migration must not restore coach INSERT policy");
  process.exit(1);
}

const membershipLock = fs
  .readdirSync(path.join(process.cwd(), "supabase/migrations"))
  .find((name) => name.endsWith("_lock_profile_role_and_team_membership.sql"));
if (!membershipLock) {
  console.error("rls-check: missing profile role and team membership lock");
  process.exit(1);
}
const membershipText = fs.readFileSync(
  path.join(process.cwd(), "supabase/migrations", membershipLock),
  "utf8"
);
const membershipRequired = [
  "auth.jwt() -> 'app_metadata' ->> 'role'",
  "profile role writes are server-owned",
  "profile role is immutable for this session",
  'drop policy if exists "team_coaches_insert_team_coach"',
  "team_coaches membership fields are immutable",
];
const membershipMissing = membershipRequired.filter((s) => !membershipText.includes(s));
if (membershipMissing.length) {
  console.error("rls-check: membership lock missing:", membershipMissing);
  process.exit(1);
}
if (/create policy "team_coaches_insert_team_coach"/i.test(membershipText)) {
  console.error("rls-check: team coach self-insert policy must not be recreated");
  process.exit(1);
}
if (/raw_user_meta_data|user_metadata\s*->>/.test(membershipText)) {
  console.error("rls-check: membership lock must not authorize from user metadata");
  process.exit(1);
}
if (/pg_catalog\.current_user\s+in\s*\(/.test(membershipText)) {
  console.error("rls-check: membership lock current_user check is not executable");
  process.exit(1);
}

const consumeRevoke = fs
  .readdirSync(path.join(process.cwd(), "supabase/migrations"))
  .find((name) => name.endsWith("_revoke_browser_consume_enrollment_invitation.sql"));
const ownerProtect = fs
  .readdirSync(path.join(process.cwd(), "supabase/migrations"))
  .find((name) => name.endsWith("_protect_team_owner_coach_id.sql"));
if (!consumeRevoke || !ownerProtect) {
  console.error("rls-check: missing consume revoke or team owner protection");
  process.exit(1);
}

console.log("rls-check: privacy_requests RLS + storage hardening migration present");
console.log("rls-check: roster isolation migration present (coach INSERT removed)");
console.log("rls-check: finalize enrollment atomicity migration present");
console.log("rls-check: profile role and team membership lock present");
console.log("rls-check: browser consume revoke and team owner protection present");
console.log("rls-check: run live smokes with docs/RLS_AND_DATA_ACCESS_SMOKE.md when credentials available");
