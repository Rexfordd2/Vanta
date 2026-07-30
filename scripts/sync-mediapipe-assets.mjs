#!/usr/bin/env node
/**
 * sync-mediapipe-assets.mjs
 *
 * Reproducibly stages MediaPipe Vision runtime assets under public/mediapipe/
 * so production CSP can stay same-origin (no jsDelivr for core pose analysis).
 *
 * - Copies WASM glue + binaries from node_modules/@mediapipe/tasks-vision
 * - Downloads the approved Pose Landmarker lite model when absent
 * - Writes Apache-2.0 NOTICE
 * - --verify fails if required files are missing (use in prebuild / preflight)
 *
 * Usage:
 *   node scripts/sync-mediapipe-assets.mjs
 *   node scripts/sync-mediapipe-assets.mjs --verify
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const TASKS_VISION_VERSION = "0.10.21";
const PKG_DIR = path.join(ROOT, "node_modules", "@mediapipe", "tasks-vision");
const WASM_SRC = path.join(PKG_DIR, "wasm");
const WASM_DEST = path.join(ROOT, "public", "mediapipe", "wasm");
const MODEL_DEST_DIR = path.join(ROOT, "public", "mediapipe", "models");
const MODEL_DEST = path.join(MODEL_DEST_DIR, "pose_landmarker_lite.task");
const NOTICE_DEST = path.join(ROOT, "public", "mediapipe", "NOTICE");

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

/** Expected size from Google-hosted lite model (bytes). */
const MODEL_EXPECTED_MIN_BYTES = 5_000_000;

const REQUIRED_WASM = [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
];

const verifyOnly = process.argv.includes("--verify");

function fail(msg) {
  console.error(`mediapipe-assets: FAIL — ${msg}`);
  process.exit(1);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function verify() {
  const missing = [];
  for (const name of REQUIRED_WASM) {
    const p = path.join(WASM_DEST, name);
    if (!fs.existsSync(p) || fs.statSync(p).size <= 0) missing.push(`wasm/${name}`);
  }
  if (!fs.existsSync(MODEL_DEST) || fs.statSync(MODEL_DEST).size < MODEL_EXPECTED_MIN_BYTES) {
    missing.push("models/pose_landmarker_lite.task");
  }
  if (!fs.existsSync(NOTICE_DEST)) missing.push("NOTICE");
  if (missing.length) {
    fail(
      `Missing required assets:\n  - ${missing.join("\n  - ")}\n` +
        `Run: node scripts/sync-mediapipe-assets.mjs`
    );
  }
  console.log("mediapipe-assets: OK — required WASM + model present under public/mediapipe/");
}

async function downloadModel() {
  if (fs.existsSync(MODEL_DEST) && fs.statSync(MODEL_DEST).size >= MODEL_EXPECTED_MIN_BYTES) {
    console.log("mediapipe-assets: model already present, skipping download");
    return;
  }
  console.log(`mediapipe-assets: downloading pose model from Google Storage…`);
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    fail(`Model download failed: HTTP ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < MODEL_EXPECTED_MIN_BYTES) {
    fail(`Model download too small (${buf.length} bytes); expected ≥ ${MODEL_EXPECTED_MIN_BYTES}`);
  }
  ensureDir(MODEL_DEST_DIR);
  fs.writeFileSync(MODEL_DEST, buf);
  console.log(`mediapipe-assets: wrote model (${buf.length} bytes)`);
}

function writeNotice() {
  const notice = `MediaPipe Tasks Vision runtime assets
=====================================

Package: @mediapipe/tasks-vision@${TASKS_VISION_VERSION}
License: Apache License 2.0
Copyright: Google LLC / MediaPipe authors

The WASM files under public/mediapipe/wasm/ are copied from the npm package
node_modules/@mediapipe/tasks-vision/wasm for same-origin serving.

The Pose Landmarker lite model under public/mediapipe/models/ is the official
MediaPipe model asset (float16 lite) hosted by Google and mirrored locally for
production CSP compliance.

See: https://developers.google.com/mediapipe
See also the Apache-2.0 license text distributed with @mediapipe/tasks-vision.
`;
  ensureDir(path.dirname(NOTICE_DEST));
  fs.writeFileSync(NOTICE_DEST, notice);
}

function syncWasm() {
  if (!fs.existsSync(PKG_DIR)) {
    fail(`@mediapipe/tasks-vision not installed. Run npm ci first.`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "package.json"), "utf8"));
  if (pkg.version !== TASKS_VISION_VERSION) {
    console.warn(
      `mediapipe-assets: WARN — installed ${pkg.version}, script pins ${TASKS_VISION_VERSION}. Update TASKS_VISION_VERSION if intentional.`
    );
  }
  if (!fs.existsSync(WASM_SRC)) {
    fail(`WASM directory missing at ${WASM_SRC}`);
  }
  ensureDir(WASM_DEST);
  for (const name of REQUIRED_WASM) {
    const src = path.join(WASM_SRC, name);
    if (!fs.existsSync(src)) fail(`Required WASM file missing in package: ${name}`);
    copyFile(src, path.join(WASM_DEST, name));
  }
  console.log(`mediapipe-assets: copied ${REQUIRED_WASM.length} WASM assets → public/mediapipe/wasm/`);
}

async function main() {
  if (verifyOnly) {
    verify();
    return;
  }
  syncWasm();
  writeNotice();
  await downloadModel();
  verify();
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
});
