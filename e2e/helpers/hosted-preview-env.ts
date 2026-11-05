import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const DENIED = [
  "puwjpnmlfwaxtrjtxxsj",
  "lmcngclletjzukksyszp",
  "duuvyyvfqbzozuhzlbek",
  "juyggnkcwfwdbhguzdgn",
];

function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    env[line.slice(0, index).trim()] = line.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

/** Loads the isolated preview env. Refuses every live Supabase project. */
export function loadHostedPreviewEnv(): Record<string, string> {
  const file = process.env.VANTA_HOSTED_ENV_FILE || `${process.env.TEMP}\\vanta-clerk-preview.env`;
  const baseURL = process.env.VANTA_PREVIEW_BASE_URL || "";
  if (!baseURL.startsWith("https://") || baseURL.includes("vanta-beta.vercel.app")) {
    throw new Error("Set VANTA_PREVIEW_BASE_URL to the verified preview deployment.");
  }
  const env = parseEnv(readFileSync(file, "utf8"));
  const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
  const ref = env.VANTA_PREVIEW_SUPABASE_PROJECT_REF || "";
  if (!ref || DENIED.includes(ref) || !url.includes(`://${ref}.supabase.co`)) {
    throw new Error("Hosted acceptance env is not the isolated preview project.");
  }
  if (DENIED.some((denied) => url.includes(denied) || JSON.stringify(env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").includes(denied))) {
    throw new Error("Hosted acceptance env contains a denied project reference.");
  }
  if (!String(env.CLERK_SECRET_KEY || "").startsWith("sk_test_")) {
    throw new Error("Hosted acceptance requires a Clerk Development secret.");
  }
  if (!String(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "").startsWith("pk_test_")) {
    throw new Error("Hosted acceptance requires a Clerk Development publishable key.");
  }
  const bypass = readFileSync(`${process.env.TEMP}\\vanta-preview-bypass.txt`, "utf8").trim();
  return {
    ...env,
    VANTA_PREVIEW_BASE_URL: baseURL.replace(/\/$/, ""),
    VERCEL_AUTOMATION_BYPASS_SECRET: bypass,
    NEXT_PUBLIC_DEMO_MODE: "false",
    VANTA_ALLOW_DEMO_MODE: "",
  };
}

export function previewQuery(sql: string): unknown {
  try {
    const output = execFileSync(
      "powershell",
      ["-NoProfile", "-File", "scripts/identity/_preview-query.ps1", "-Query", sql],
      { encoding: "utf8" },
    ).trim();
    if (!output) return null;
    return JSON.parse(output);
  } catch (error) {
    const stdout = error instanceof Error && "stdout" in error ? String(error.stdout ?? "") : "";
    const stderr = error instanceof Error && "stderr" in error ? String(error.stderr ?? "") : "";
    throw new Error((stdout || stderr || "preview query failed").slice(0, 500));
  }
}
