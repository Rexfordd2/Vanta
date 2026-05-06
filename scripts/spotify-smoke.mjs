#!/usr/bin/env node
/**
 * Narrow Spotify readiness smoke: client-credentials token + track search.
 *
 * Loads merged env like sibling scripts. Never prints client secret, tokens, or raw OAuth responses.
 *
 * Usage:
 *   node scripts/spotify-smoke.mjs
 *   node scripts/spotify-smoke.mjs --query=workout
 *
 * Flags:
 *   --require   Exit 1 when SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET missing (CI gate).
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
const SEARCH_QUERY = (queryArg ? queryArg.split("=").slice(1).join("=") : "workout").trim() || "workout";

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

const SPOTIFY_TRACK_ID_RE = /^[A-Za-z0-9]+$/;

function pickArtworkUrl(album) {
  if (!isRecord(album) || !Array.isArray(album.images)) return null;
  const ranked = album.images
    .filter(isRecord)
    .map((img) => ({
      url: typeof img.url === "string" ? img.url.trim() : "",
      w: typeof img.width === "number" && Number.isFinite(img.width) ? img.width : 0,
    }))
    .filter((x) => x.url.startsWith("https://"))
    .sort((a, b) => b.w - a.w);
  return ranked[0]?.url ?? null;
}

function albumNameFromRaw(album) {
  if (!isRecord(album)) return null;
  const name = typeof album.name === "string" ? album.name.trim() : "";
  return name || null;
}

/** Mirrors parseOpenSpotifyTrackWebUrl in src/lib/spotify/spotify-client.ts */
function parseOpenSpotifyTrackWebUrl(raw) {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return null;
    if (!u.hostname.toLowerCase().endsWith("open.spotify.com")) return null;
    const segments = u.pathname.split("/").filter(Boolean);
    const trackIdx = segments.lastIndexOf("track");
    if (trackIdx < 0 || trackIdx >= segments.length - 1) return null;
    const id = (segments[trackIdx + 1] ?? "").split("?")[0] ?? "";
    if (!id || !SPOTIFY_TRACK_ID_RE.test(id)) return null;
    return `https://open.spotify.com/track/${id}`;
  } catch {
    return null;
  }
}

/**
 * Same safe surface as normalizeSpotifyTrack in src/lib/spotify/spotify-client.ts
 */
function normalizeSpotifyTrack(raw) {
  if (!isRecord(raw)) return null;

  const providerTrackId =
    typeof raw.id === "string" ? raw.id.trim() : raw.id != null ? String(raw.id).trim() : "";
  if (!providerTrackId || !SPOTIFY_TRACK_ID_RE.test(providerTrackId)) return null;

  const title = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!title) return null;

  let externalUrl = null;
  if (isRecord(raw.external_urls) && typeof raw.external_urls.spotify === "string") {
    externalUrl = parseOpenSpotifyTrackWebUrl(raw.external_urls.spotify.trim());
  }
  if (!externalUrl) {
    return null;
  }

  let artist = null;
  if (Array.isArray(raw.artists)) {
    const names = raw.artists
      .filter(isRecord)
      .map((a) => (typeof a.name === "string" ? a.name.trim() : ""))
      .filter(Boolean);
    artist = names.length ? names.join(", ") : null;
  }

  let durationMs = null;
  if (typeof raw.duration_ms === "number" && Number.isFinite(raw.duration_ms)) {
    durationMs = Math.round(raw.duration_ms);
  }

  const explicit = typeof raw.explicit === "boolean" ? raw.explicit : undefined;
  const popularity =
    typeof raw.popularity === "number" && Number.isFinite(raw.popularity)
      ? raw.popularity
      : undefined;

  const artworkUrl = pickArtworkUrl(raw.album);
  const albumName = albumNameFromRaw(raw.album);

  return {
    providerTrackId,
    title,
    artist,
    externalUrl,
    artworkUrl,
    durationMs,
    explicit,
    popularity,
    albumName,
  };
}

function assertNormalizedSafe(track) {
  const blob = JSON.stringify(track).toLowerCase();
  const forbidden = [
    "preview_url",
    "preview-url",
    "p.scdn.co",
    "audio-preview",
    "/stream",
    "access_token",
    "refresh_token",
    "client_secret",
  ];
  for (const f of forbidden) {
    if (blob.includes(f)) {
      throw new Error(`Normalized result leaked unexpected token: ${f}`);
    }
  }
  const allowedKeys = new Set([
    "providerTrackId",
    "title",
    "artist",
    "externalUrl",
    "artworkUrl",
    "durationMs",
    "explicit",
    "popularity",
    "albumName",
  ]);
  for (const k of Object.keys(track)) {
    if (!allowedKeys.has(k)) {
      throw new Error(`Unexpected normalized key: ${k}`);
    }
  }
}

async function fetchToken(tokenUrl, clientId, clientSecret) {
  const res = await fetch(tokenUrl.replace(/\/$/, ""), {
    method: "POST",
    headers: {
      accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: toBasicAuthHeader(clientId, clientSecret),
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    throw new Error(`Spotify token request failed (HTTP ${res.status}).`);
  }
  const json = await res.json();
  if (!isRecord(json) || typeof json.access_token !== "string") {
    throw new Error("Invalid Spotify token response shape.");
  }
  return json.access_token;
}

async function searchTracks(apiBaseUrl, token, q, market) {
  const base = apiBaseUrl.replace(/\/$/, "");
  const params = new URLSearchParams({
    type: "track",
    q,
    limit: "15",
  });
  if (market && /^[A-Za-z]{2}$/.test(market)) {
    params.set("market", market.toUpperCase());
  }
  const url = `${base}/v1/search?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Spotify search failed (HTTP ${res.status}).`);
  }
  return res.json();
}

function printResult(ok, msg) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}`);
}

async function main() {
  console.log("\n-- spotify-smoke");
  const merged = {};
  for (const rel of ENV_FILES) {
    Object.assign(merged, parseEnvFile(path.join(ROOT, rel)));
  }

  const clientId = getEnv(merged, "SPOTIFY_CLIENT_ID");
  const clientSecret = getEnv(merged, "SPOTIFY_CLIENT_SECRET");
  const apiBaseUrl = getEnv(merged, "SPOTIFY_API_BASE_URL") || "https://api.spotify.com";
  const tokenUrl = getEnv(merged, "SPOTIFY_TOKEN_URL") || "https://accounts.spotify.com/api/token";
  const marketRaw = getEnv(merged, "SPOTIFY_MARKET");

  if (!clientId || !clientSecret) {
    printResult(
      true,
      "Config readiness: not connected (SPOTIFY_CLIENT_ID / SECRET absent) — expected safe state."
    );
    if (requireEnv) {
      printResult(false, "--require set but Spotify env missing.");
      process.exit(1);
    }
    process.exit(0);
  }

  printResult(
    true,
    "Config readiness: both SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET present (values not printed)."
  );

  let token;
  try {
    token = await fetchToken(tokenUrl, clientId, clientSecret);
  } catch (e) {
    printResult(false, e instanceof Error ? e.message : "Token request error.");
    process.exit(1);
  }
  if (!token?.length) {
    printResult(false, "Empty token.");
    process.exit(1);
  }
  printResult(true, "Client-credentials token obtained (token value not printed).");

  let json;
  try {
    json = await searchTracks(apiBaseUrl, token, SEARCH_QUERY, marketRaw);
  } catch (e) {
    printResult(false, e instanceof Error ? e.message : "Search error.");
    process.exit(1);
  }

  const items =
    isRecord(json) && isRecord(json.tracks) && Array.isArray(json.tracks.items)
      ? json.tracks.items
      : [];

  const normalized = [];
  for (const item of items) {
    const n = normalizeSpotifyTrack(item);
    if (n) {
      assertNormalizedSafe(n);
      normalized.push(n);
    }
  }

  printResult(
    true,
    `Search query="${SEARCH_QUERY}" → ${normalized.length} normalized tracks (metadata only; no preview/audio URLs in normalized objects).`
  );

  if (normalized.length > 0) {
    const sample = normalized[0];
    console.log(
      `         ↳ sample: title=${JSON.stringify(sample.title)} artist=${JSON.stringify(sample.artist)} external host=open.spotify.com`
    );
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
