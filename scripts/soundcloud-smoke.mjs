#!/usr/bin/env node
/**
 * Narrow SoundCloud readiness smoke: client-credentials token + public track search.
 *
 * Loads merged env like sibling scripts. Never prints client secret, tokens, or raw OAuth responses.
 *
 * Usage:
 *   node scripts/soundcloud-smoke.mjs
 *   node scripts/soundcloud-smoke.mjs --query=workout
 *
 * Flags:
 *   --require   Exit 1 when SOUNDCLOUD_CLIENT_ID / SOUNDCLOUD_CLIENT_SECRET missing (CI gate).
 *
 * Exit codes:
 *   0  Skipped (no env) unless --require | or search OK / expected empty
 *   1  Missing env with --require | token failure | API failure | unsafe field leak in normalized results
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ENV_FILES = [".env.preview.secure", ".env.production.secure", ".env.local", ".env"];

const args = process.argv.slice(2);
const requireEnv = args.includes("--require");
const queryArg = args.find((a) => a.startsWith("--query="));
const SEARCH_QUERY = (queryArg ? queryArg.split("=").slice(1).join("=") : "lofi").trim() || "lofi";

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
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function getEnv(mergedEnv, key) {
  const runtime = process.env[key]?.trim();
  if (runtime) return runtime;
  return mergedEnv[key]?.trim() ?? "";
}

function isRecord(x) {
  return x != null && typeof x === "object" && !Array.isArray(x);
}

function toBasicAuthHeader(clientId, clientSecret) {
  const pair = `${clientId}:${clientSecret}`;
  return `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
}

/**
 * Same safe surface as `normalizeSoundCloudTrack` in src/lib/soundcloud/soundcloud-client.ts
 * — no stream / transcode URLs.
 */
function normalizeSoundCloudTrack(raw) {
  if (!isRecord(raw)) return null;
  const providerTrackId = raw.id != null ? String(raw.id).trim() : "";
  if (!providerTrackId) return null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) return null;
  const permalinkUrl = typeof raw.permalink_url === "string" ? raw.permalink_url.trim() : "";
  if (!permalinkUrl || !permalinkUrl.includes("soundcloud.com")) return null;
  let artist = null;
  if (isRecord(raw.user) && typeof raw.user.username === "string") {
    artist = raw.user.username.trim() || null;
  }
  let artworkUrl = null;
  if (typeof raw.artwork_url === "string" && raw.artwork_url.trim()) {
    artworkUrl = raw.artwork_url.replace(/-large\./, "-t500x500.");
  }
  let durationMs = null;
  if (typeof raw.duration === "number" && Number.isFinite(raw.duration)) {
    durationMs = Math.round(raw.duration);
  }
  return {
    providerTrackId,
    title,
    artist,
    permalinkUrl,
    artworkUrl,
    durationMs,
  };
}

function extractTrackList(json) {
  if (Array.isArray(json)) return json;
  if (isRecord(json)) {
    if (Array.isArray(json.collection)) return json.collection;
    if (Array.isArray(json.tracks)) return json.tracks;
    if (json.kind === "track") return [json];
  }
  return [];
}

function assertNormalizedSafe(track) {
  const blob = JSON.stringify(track).toLowerCase();
  const forbidden = ["stream_url", "download_url", "transcodings", "/stream?", "media.soundcloud"];
  for (const f of forbidden) {
    if (blob.includes(f)) {
      throw new Error(`Normalized result leaked unexpected token: ${f}`);
    }
  }
  const allowedKeys = new Set([
    "providerTrackId",
    "title",
    "artist",
    "permalinkUrl",
    "artworkUrl",
    "durationMs",
  ]);
  for (const k of Object.keys(track)) {
    if (!allowedKeys.has(k)) {
      throw new Error(`Unexpected normalized key: ${k}`);
    }
  }
}

async function fetchToken(apiBaseUrl, authBaseUrl, clientId, clientSecret) {
  const res = await fetch(`${authBaseUrl.replace(/\/$/, "")}/oauth/token`, {
    method: "POST",
    headers: {
      accept: "application/json; charset=utf-8",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: toBasicAuthHeader(clientId, clientSecret),
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    throw new Error(`SoundCloud token request failed (HTTP ${res.status}).`);
  }
  const json = await res.json();
  if (!isRecord(json) || typeof json.access_token !== "string") {
    throw new Error("Invalid SoundCloud token response shape.");
  }
  return json.access_token;
}

async function searchTracks(apiBaseUrl, token, q) {
  const base = apiBaseUrl.replace(/\/$/, "");
  const url = `${base}/tracks?q=${encodeURIComponent(q)}&limit=15&linked_partitioning=false`;
  const res = await fetch(url, {
    headers: {
      accept: "application/json; charset=utf-8",
      Authorization: `OAuth ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error(`SoundCloud search failed (HTTP ${res.status}).`);
  }
  return res.json();
}

function printResult(ok, msg) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}`);
}

async function main() {
  console.log("\n-- soundcloud-smoke");
  const merged = {};
  for (const rel of ENV_FILES) {
    Object.assign(merged, parseEnvFile(path.join(ROOT, rel)));
  }

  const clientId = getEnv(merged, "SOUNDCLOUD_CLIENT_ID");
  const clientSecret = getEnv(merged, "SOUNDCLOUD_CLIENT_SECRET");
  const apiBaseUrl = getEnv(merged, "SOUNDCLOUD_API_BASE_URL") || "https://api.soundcloud.com";
  const authBaseUrl = getEnv(merged, "SOUNDCLOUD_AUTH_BASE_URL") || "https://secure.soundcloud.com";

  if (!clientId || !clientSecret) {
    printResult(true, "Config readiness: not connected (SOUNDCLOUD_CLIENT_ID / SECRET absent) — expected safe state.");
    if (requireEnv) {
      printResult(false, "--require set but SoundCloud env missing.");
      process.exit(1);
    }
    process.exit(0);
  }

  printResult(true, "Config readiness: both SOUNDCLOUD_CLIENT_ID and SOUNDCLOUD_CLIENT_SECRET present (values not printed).");

  let token;
  try {
    token = await fetchToken(apiBaseUrl, authBaseUrl, clientId, clientSecret);
  } catch (e) {
    printResult(false, e instanceof Error ? e.message : "Token request error.");
    process.exit(1);
  }
  if (!token?.length) {
    printResult(false, "Empty token.");
    process.exit(1);
  }
  printResult(true, "OAuth client-credentials token obtained (token value not printed).");

  let json;
  try {
    json = await searchTracks(apiBaseUrl, token, SEARCH_QUERY);
  } catch (e) {
    printResult(false, e instanceof Error ? e.message : "Search error.");
    process.exit(1);
  }

  const list = extractTrackList(json);
  const normalized = [];
  for (const item of list) {
    const n = normalizeSoundCloudTrack(item);
    if (n) {
      assertNormalizedSafe(n);
      normalized.push(n);
    }
  }

  printResult(
    true,
    `Search query="${SEARCH_QUERY}" → ${normalized.length} normalized tracks (permalink / artwork / metadata only; no stream URLs in normalized objects).`
  );

  if (normalized.length > 0) {
    const sample = normalized[0];
    console.log(
      `         ↳ sample: title=${JSON.stringify(sample.title)} artist=${JSON.stringify(sample.artist)} permalink host=soundcloud.com`
    );
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
