#!/usr/bin/env node
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const ENV_FILES = [".env.preview.secure", ".env.local", ".env"];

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

function loadEnv() {
  const merged = {};
  for (const file of ENV_FILES) {
    Object.assign(merged, parseEnvFile(file));
  }
  return merged;
}

async function listAllUsers(admin) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...(data?.users ?? []));
    if ((data?.users?.length ?? 0) < 200) break;
  }
  return users;
}

async function main() {
  const env = loadEnv();
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (!supabaseUrl || !serviceKey) throw new Error("Missing env vars");

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const users = await listAllUsers(admin);
  const coach = users.find((u) => (u.email ?? "").toLowerCase() === "coach-smoke@vanta.test");

  if (!coach) {
    console.log("coach-smoke user not found");
    process.exit(1);
  }

  console.log("coach-smoke app_metadata.role:", coach.app_metadata?.role ?? null);
  console.log("coach-smoke user_metadata.role:", coach.user_metadata?.role ?? null);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
