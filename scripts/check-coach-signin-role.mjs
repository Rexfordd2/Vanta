#!/usr/bin/env node
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const ENV_FILES = [".env.preview.secure", ".env.local", ".env"];
const EMAIL = "coach-smoke@vanta.test";
const PASSWORD = "CoachSmoke!Temp2026";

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

async function main() {
  const env = loadEnv();
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  if (!supabaseUrl || !anonKey) throw new Error("Missing env vars");

  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.signInWithPassword({
    email: EMAIL,
    password: PASSWORD,
  });
  if (error || !data.user) throw error ?? new Error("signInWithPassword failed");

  console.log("signIn user app_metadata.role:", data.user.app_metadata?.role ?? null);
  console.log("signIn user user_metadata.role:", data.user.user_metadata?.role ?? null);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
