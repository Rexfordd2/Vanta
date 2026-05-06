#!/usr/bin/env node
/**
 * Narrow RLS smoke for public.music_tracks.
 *
 * Loads credentials from process env and the same merged .env chain as sibling smoke scripts.
 * Never prints URLs, keys, service role tokens, or passwords.
 *
 * Depends on staging smoke athletes from scripts/staging-auth-rls-smoke.mjs.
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

function manualTrackPayload(creatorId, tag) {
  return {
    created_by: creatorId,
    provider: "manual",
    provider_track_id: null,
    title: `Smoke RLS ${tag}`,
    artist: "Smoke",
    bpm: 111,
    duration_ms: null,
    artwork_url: null,
    preview_url: null,
    embed_url: null,
    external_url: null,
    storage_path: null,
    playback_type: "none",
    rights_status: "user_provided",
    license_label: null,
    license_url: null,
    movement_tags: ["pocket"],
    mood_tags: ["focus"],
    visibility: "private",
    is_app_preset: false,
    raw_metadata: { smoke_tag: tag },
  };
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
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.");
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
  /** @type {{ id: string } | null} */
  let createdRow = null;

  console.log("\nMusic tracks RLS smoke");

  try {
    const tag = `${Date.now()}`;
    const ins = await athleteAClient
      .from("music_tracks")
      .insert(manualTrackPayload(athleteA.id, tag))
      .select("id")
      .single();
    createdRow = ins.data ?? null;
    printResult(
      !ins.error && Boolean(createdRow?.id),
      "athlete can insert own manual private track",
      ins.error?.message ?? (createdRow?.id ? "created" : "no id")
    );
    if (!createdRow?.id) {
      console.log("\nOverall: FAIL — cannot seed row");
      process.exit(1);
    }

    const ownRead = await athleteAClient
      .from("music_tracks")
      .select("id")
      .eq("id", createdRow.id)
      .maybeSingle();
    printResult(
      !ownRead.error && ownRead.data?.id === createdRow.id,
      "athlete can read own track",
      ownRead.error?.message ?? `${ownRead.data ? "got row" : "no row"}`
    );

    const peerRead = await athleteBClient
      .from("music_tracks")
      .select("id")
      .eq("id", createdRow.id)
      .maybeSingle();
    printResult(
      !peerRead.error && peerRead.data == null,
      "peer cannot read private track owned by athlete A",
      peerRead.error?.message ?? `${peerRead.data ? "unexpected row" : "no row"}`
    );

    const peerDel = await athleteBClient
      .from("music_tracks")
      .delete()
      .eq("id", createdRow.id)
      .select("id");
    printResult(
      !peerDel.error && (peerDel.data?.length ?? 0) === 0,
      "peer delete does not remove another athlete track",
      peerDel.error?.message ?? `${peerDel.data?.length ?? 0} row(s) affected`
    );

    const presets = await athleteAClient
      .from("music_tracks")
      .select("id,is_app_preset,title")
      .eq("is_app_preset", true);
    printResult(
      !presets.error && (presets.data?.length ?? 0) >= 1,
      "authenticated athlete can read at least one app preset",
      presets.error?.message ?? `${presets.data?.length ?? 0} preset(s)`
    );

    const anonOnly = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anonRes = await anonOnly.from("music_tracks").select("id").limit(5);
    printResult(
      !anonRes.error && (anonRes.data?.length ?? 0) === 0,
      "anonymous (no JWT) cannot read tracks",
      anonRes.error?.message ?? `${anonRes.data?.length ?? 0} row(s)`
    );

    const ownDel = await athleteAClient.from("music_tracks").delete().eq("id", createdRow.id).select("id");
    printResult(
      !ownDel.error && (ownDel.data?.length ?? 0) === 1,
      "athlete can delete own manual track",
      ownDel.error?.message ?? `${ownDel.data?.length ?? 0} row(s)`
    );

    createdRow = null;

    const anyFail =
      Boolean(ins.error) ||
      Boolean(ownRead.error) ||
      peerRead.data != null ||
      (peerDel.data?.length ?? 0) > 0 ||
      Boolean(presets.error) ||
      (presets.data?.length ?? 0) < 1 ||
      Boolean(anonRes.error) ||
      (anonRes.data?.length ?? 0) > 0 ||
      Boolean(ownDel.error) ||
      (ownDel.data?.length ?? 0) !== 1;

    if (anyFail) {
      console.log("\nOverall: FAIL");
      process.exit(1);
    }

    console.log("\nOverall: PASS — all policy cases succeeded; test row removed.");
  } finally {
    if (createdRow?.id) {
      await admin.from("music_tracks").delete().eq("id", createdRow.id);
    }
  }
}

main().catch((error) => {
  console.error("\nFatal error:", error.message);
  process.exit(1);
});
