#!/usr/bin/env node
/**
 * Ensures a tiny synthetic MP4 exists for Playwright upload smoke tests.
 * Does not commit media — writes to tmp/e2e-valid-short.mp4 (gitignored).
 *
 * Usage:
 *   node scripts/ensure-e2e-video-fixture.mjs
 *
 * For real-device QA, replace with a short non-private clip (<30s) at the same path.
 */
import fs from "node:fs";
import path from "node:path";

const FIXTURE_PATH = path.resolve(process.cwd(), "tmp/e2e-valid-short.mp4");

// Minimum valid ftyp+mdat — same bytes as scripts/smoke-test-upload.mjs
const MINIMAL_MP4 = Buffer.from(
  "0000001466747970" +
    "69736f6d" +
    "00000001" +
    "69736f6d" +
    "00000008" +
    "6d646174",
  "hex"
);

export const E2E_VIDEO_FIXTURE_MESSAGE =
  "Add a short non-private test video at tmp/e2e-valid-short.mp4 (or run: node scripts/ensure-e2e-video-fixture.mjs).";

export function ensureE2eVideoFixture() {
  if (fs.existsSync(FIXTURE_PATH) && fs.statSync(FIXTURE_PATH).size > 0) {
    return FIXTURE_PATH;
  }
  fs.mkdirSync(path.dirname(FIXTURE_PATH), { recursive: true });
  fs.writeFileSync(FIXTURE_PATH, MINIMAL_MP4);
  console.log(`Created synthetic fixture: ${FIXTURE_PATH}`);
  return FIXTURE_PATH;
}

export function requireE2eVideoFixture() {
  if (fs.existsSync(FIXTURE_PATH) && fs.statSync(FIXTURE_PATH).size > 0) {
    return FIXTURE_PATH;
  }
  throw new Error(E2E_VIDEO_FIXTURE_MESSAGE);
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  ensureE2eVideoFixture();
}
