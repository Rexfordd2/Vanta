#!/usr/bin/env node
/**
 * Storage + RLS smoke for private music-tracks bucket and uploaded_mp3 rows.
 *
 * Requires seeded athletes from scripts/staging-auth-rls-smoke.mjs.
 * Never logs signed URLs, secrets, or file contents.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const ROOT = process.cwd();
const ENV_FILES = [".env.preview.secure", ".env.production.secure", ".env.local", ".env"];
const PASSWORD = "Smoke!Lift2026#";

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

function printResult(ok, msg, detail = "") {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}${detail ? ` — ${detail}` : ""}`);
}

/** Minimal MPEG audio frame sync bytes (not a full song; Storage accepts with audio/mpeg). */
function tinyMp3Buffer() {
  return Buffer.from([
    0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
}

async function main() {
  const loadedEnv = {};
  for (const rel of ENV_FILES) {
    Object.assign(loadedEnv, parseEnvFile(path.join(ROOT, rel)));
  }

  const supabaseUrl = getEnv(loadedEnv, "NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = getEnv(loadedEnv, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const serviceRole = getEnv(loadedEnv, "SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRole) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  const admin = createClient(supabaseUrl, serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const users = [];
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...(data?.users ?? []));
    if ((data?.users?.length ?? 0) < 200) break;
    page += 1;
  }

  const userByEmail = (email) =>
    users.find((u) => (u.email ?? "").toLowerCase() === email.toLowerCase());

  const athleteA = userByEmail("athlete-smoke@vanta.test");
  const athleteB = userByEmail("athlete-unrelated-smoke@vanta.test");
  if (!athleteA || !athleteB) {
    throw new Error("Smoke users not found. Run scripts/staging-auth-rls-smoke.mjs first.");
  }

  const signIn = async (email) => {
    const client = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw error;
    return client;
  };

  const athleteAClient = await signIn("athlete-smoke@vanta.test");
  const athleteBClient = await signIn("athlete-unrelated-smoke@vanta.test");
  const bucket = "music-tracks";
  const tag = `smoke-${Date.now()}`;
  /** @type {string | null} */
  let trackId = null;
  /** @type {string | null} */
  let storagePath = null;

  console.log("\nMusic upload storage + RLS smoke");

  try {
    const ins = await athleteAClient
      .from("music_tracks")
      .insert({
        created_by: athleteA.id,
        provider: "uploaded_mp3",
        provider_track_id: null,
        title: `Smoke upload ${tag}`,
        artist: "Smoke",
        bpm: 100,
        duration_ms: null,
        artwork_url: null,
        preview_url: null,
        embed_url: null,
        external_url: null,
        storage_path: null,
        playback_type: "upload",
        rights_status: "user_provided",
        license_label: null,
        license_url: null,
        movement_tags: [],
        mood_tags: [],
        visibility: "private",
        is_app_preset: false,
        raw_metadata: { smoke_upload: true },
      })
      .select("id")
      .single();

    trackId = ins.data?.id ?? null;
    printResult(
      !ins.error && Boolean(trackId),
      "athlete can insert uploaded_mp3 row (storage_path null)",
      ins.error?.message ?? ""
    );
    if (!trackId) {
      console.log("\nOverall: FAIL — no row");
      process.exit(1);
    }

    storagePath = `${athleteA.id}/${trackId}/smoke-${tag}.mp3`;
    const body = tinyMp3Buffer();
    const up = await athleteAClient.storage.from(bucket).upload(storagePath, body, {
      contentType: "audio/mpeg",
      upsert: false,
    });
    printResult(!up.error, "athlete can upload MP3 to scoped path", up.error?.message ?? "");

    const patch = await athleteAClient
      .from("music_tracks")
      .update({ storage_path: storagePath })
      .eq("id", trackId)
      .select("id")
      .single();
    printResult(
      !patch.error && patch.data?.id === trackId,
      "athlete can set storage_path on own track",
      patch.error?.message ?? ""
    );

    const signedA = await athleteAClient.storage.from(bucket).createSignedUrl(storagePath, 60);
    printResult(
      Boolean(signedA.data?.signedUrl && !signedA.error),
      "owner receives signed URL",
      signedA.error?.message ?? (signedA.data?.signedUrl ? "ok" : "empty")
    );

    const signedB = await athleteBClient.storage.from(bucket).createSignedUrl(storagePath, 60);
    printResult(
      Boolean(signedB.error || !signedB.data?.signedUrl),
      "peer cannot mint signed URL for private object",
      signedB.error?.message ?? "blocked or empty"
    );

    const peerRow = await athleteBClient
      .from("music_tracks")
      .select("id")
      .eq("id", trackId)
      .maybeSingle();
    printResult(
      peerRow.data == null && !peerRow.error,
      "peer cannot read private music_tracks row",
      peerRow.error?.message ?? (peerRow.data ? "leak" : "hidden")
    );

    const anon = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anonSigned = await anon.storage.from(bucket).createSignedUrl(storagePath, 60);
    printResult(
      Boolean(anonSigned.error || !anonSigned.data?.signedUrl),
      "anonymous cannot mint signed URL",
      anonSigned.error?.message ?? "blocked or empty"
    );

    const delObj = await athleteAClient.storage.from(bucket).remove([storagePath]);
    printResult(!delObj.error, "athlete can delete own object", delObj.error?.message ?? "");

    const delRow = await athleteAClient
      .from("music_tracks")
      .delete()
      .eq("id", trackId)
      .select("id");
    printResult(
      !delRow.error && (delRow.data?.length ?? 0) === 1,
      "athlete can delete own uploaded_mp3 row",
      delRow.error?.message ?? `${delRow.data?.length ?? 0} row(s)`
    );

    trackId = null;
    storagePath = null;

    const anyFail =
      Boolean(ins.error) ||
      Boolean(up.error) ||
      Boolean(patch.error) ||
      !signedA.data?.signedUrl ||
      Boolean(signedB.data?.signedUrl) ||
      peerRow.data != null ||
      Boolean(anonSigned.data?.signedUrl) ||
      Boolean(delObj.error) ||
      Boolean(delRow.error) ||
      (delRow.data?.length ?? 0) !== 1;

    if (anyFail) {
      console.log("\nOverall: FAIL");
      process.exit(1);
    }

    console.log("\nOverall: PASS — upload, isolation, signed URL rules, cleanup.");
  } finally {
    if (storagePath) {
      await admin.storage.from(bucket).remove([storagePath]).catch(() => {});
    }
    if (trackId) {
      await admin.from("music_tracks").delete().eq("id", trackId).catch(() => {});
    }
  }
}

main().catch((error) => {
  console.error("\nFatal error:", error.message);
  process.exit(1);
});
