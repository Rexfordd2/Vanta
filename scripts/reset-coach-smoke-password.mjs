#!/usr/bin/env node
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const ENV_FILES = [".env.preview.secure", ".env.local", ".env"];
const TARGET_EMAIL = "coach-smoke@vanta.test";
const TEMP_PASSWORD = "CoachSmoke!Temp2026";

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith("\"") && val.endsWith("\"")) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function mergedEnv() {
  const merged = {};
  for (const file of ENV_FILES) {
    Object.assign(merged, parseEnvFile(file));
  }
  return merged;
}

async function listAllUsers(admin) {
  const users = [];
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...(data?.users ?? []));
    if ((data?.users?.length ?? 0) < 200) break;
    page += 1;
  }
  return users;
}

async function main() {
  const env = mergedEnv();
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing Supabase env vars.");
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const users = await listAllUsers(admin);
  const user = users.find((entry) => (entry.email ?? "").toLowerCase() === TARGET_EMAIL);
  if (!user) {
    throw new Error("coach smoke account not found");
  }

  const { error } = await admin.auth.admin.updateUserById(user.id, {
    password: TEMP_PASSWORD,
    email_confirm: true,
    app_metadata: { ...(user.app_metadata ?? {}), role: "coach" },
  });
  if (error) throw error;

  console.log("coach smoke credential staged");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
