import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (key) env[key] = value;
  }
  return env;
}

/** Loads the Development Clerk key file and the local Supabase API keys. */
export function loadClerkLocalEnv(): Record<string, string> {
  const file = process.env.VANTA_CLERK_DEVELOPMENT_ENV_FILE;
  if (!file) {
    throw new Error("Set VANTA_CLERK_DEVELOPMENT_ENV_FILE to a Development env file.");
  }
  const clerk = parseEnv(readFileSync(file, "utf8"));
  const secret = clerk.CLERK_SECRET_KEY ?? "";
  const publishable =
    clerk.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ??
    clerk.CLERK_PUBLISHABLE_KEY ??
    "";
  if (!secret.startsWith("sk_test_") || !publishable.startsWith("pk_test_")) {
    throw new Error("Browser acceptance requires Development pk_test_ and sk_test_ keys.");
  }

  const status = execFileSync("supabase", ["status", "-o", "env"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const local = parseEnv(status);
  const supabaseUrl = local.API_URL;
  const anonKey = local.ANON_KEY;
  const serviceKey = local.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceKey) {
    throw new Error("Local Supabase status did not include the API URL and keys.");
  }

  return {
    CLERK_SECRET_KEY: secret,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishable,
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    NEXT_PUBLIC_DEMO_MODE: "false",
    VANTA_ALLOW_DEMO_MODE: "",
    NEXT_PUBLIC_APP_URL: "http://localhost:3310",
  };
}
