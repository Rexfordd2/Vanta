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

console.log("rls-check: privacy_requests RLS + storage hardening migration present");
console.log("rls-check: run live smokes with docs/RLS_AND_DATA_ACCESS_SMOKE.md when credentials available");
