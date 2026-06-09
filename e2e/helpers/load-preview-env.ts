import fs from "node:fs";
import path from "node:path";

const ENV_FILES = [".env.preview.secure", ".env.production.secure", ".env.local", ".env"];

function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, "utf8");
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function loadPreviewEnvFiles(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const fileName of ENV_FILES) {
    Object.assign(merged, parseEnvFile(path.resolve(process.cwd(), fileName)));
  }
  return merged;
}

/** Production smoke — overlay `.env.production.secure` so it wins over `.env.local`. */
export function loadProductionEnvFiles(): Record<string, string> {
  const merged = loadPreviewEnvFiles();
  const productionOnly = parseEnvFile(path.resolve(process.cwd(), ".env.production.secure"));
  for (const [key, value] of Object.entries(productionOnly)) {
    if (value.trim()) merged[key] = value;
  }
  return merged;
}

export function getPreviewEnv(
  mergedEnv: Record<string, string>,
  key: string
): string | undefined {
  const runtime = process.env[key]?.trim();
  if (runtime) return runtime;
  const fileVal = mergedEnv[key]?.trim();
  return fileVal || undefined;
}

/** Closed-beta production host — used as production-smoke default when env is unset. */
export const DEFAULT_PRODUCTION_BETA_URL = "https://vanta-beta.vercel.app";

export function resolvePreviewBaseUrl(mergedEnv: Record<string, string>): string {
  return (
    getPreviewEnv(mergedEnv, "APP_URL") ??
    getPreviewEnv(mergedEnv, "PLAYWRIGHT_BASE_URL") ??
    getPreviewEnv(mergedEnv, "STAGING_BASE_URL") ??
    getPreviewEnv(mergedEnv, "LAUNCH_BASE_URL") ??
    getPreviewEnv(mergedEnv, "NEXT_PUBLIC_APP_URL") ??
    "http://127.0.0.1:3000"
  ).replace(/\/$/, "");
}

/** Production/beta smoke — never falls back to preview-only APP_URL. */
export function resolveProductionBaseUrl(mergedEnv: Record<string, string>): string {
  return (
    getPreviewEnv(mergedEnv, "PRODUCTION_BASE_URL") ??
    getPreviewEnv(mergedEnv, "PLAYWRIGHT_BASE_URL") ??
    getPreviewEnv(mergedEnv, "STAGING_BASE_URL") ??
    getPreviewEnv(mergedEnv, "NEXT_PUBLIC_APP_URL") ??
    DEFAULT_PRODUCTION_BETA_URL
  ).replace(/\/$/, "");
}

export function isRemotePreviewUrl(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    return host !== "127.0.0.1" && host !== "localhost";
  } catch {
    return false;
  }
}

export function buildVercelBypassHeaders(
  mergedEnv: Record<string, string>
): Record<string, string> | undefined {
  const secret = getPreviewEnv(mergedEnv, "VERCEL_AUTOMATION_BYPASS_SECRET");
  if (!secret) return undefined;
  return { "x-vercel-protection-bypass": secret };
}
