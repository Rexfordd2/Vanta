#!/usr/bin/env node
/**
 * V2 motion capture benchmark: real MediaPipe in headless Chromium, V1 vs V2 on the
 * same clips. Development tooling only; never runs in CI or against production.
 *
 * Usage:
 *   node scripts/v2-capture-benchmark/run.mjs <clips.json> <outDir>
 *
 * clips.json: [{ "id", "path", "movementId", "cameraAngle", "exerciseType"? }]
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const [clipsArg, outArg] = process.argv.slice(2);
if (!clipsArg || !outArg) {
  console.error("usage: run.mjs <clips.json> <outDir>");
  process.exit(2);
}
const clips = JSON.parse(fs.readFileSync(clipsArg, "utf8"));
const outDir = path.resolve(outArg);
fs.mkdirSync(path.join(outDir, "frames"), { recursive: true });
fs.mkdirSync(path.join(outDir, "sessions"), { recursive: true });

const bundle = await build({
  entryPoints: [path.join(__dirname, "browser-entry.ts")],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  alias: { "@": path.join(ROOT, "src") },
  define: { "process.env": "{}" },
  logLevel: "warning",
});
const js = bundle.outputFiles[0].text;

const MIME = { ".js": "text/javascript", ".wasm": "application/wasm", ".task": "application/octet-stream", ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm" };
const clipById = new Map(clips.map((c) => [c.id, path.resolve(path.dirname(clipsArg), c.path)]));
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<!doctype html><html><body><script src="/bench.js"></script></body></html>');
    return;
  }
  if (url.pathname === "/bench.js") {
    res.writeHead(200, { "content-type": "text/javascript" });
    res.end(js);
    return;
  }
  let file = null;
  if (url.pathname.startsWith("/mediapipe/")) {
    file = path.join(ROOT, "public", url.pathname);
  } else if (url.pathname.startsWith("/clips/")) {
    file = clipById.get(decodeURIComponent(url.pathname.slice(7)));
  }
  if (!file || !fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// BENCH_CHROMIUM_ARGS adds launch flags, e.g. "--disable-3d-apis" to take the app's own
// GPU-to-CPU fallback on machines whose WebGL is software-emulated.
const extraArgs = (process.env.BENCH_CHROMIUM_ARGS ?? "").split(/\s+/).filter(Boolean);
const browser = await chromium.launch({
  args: ["--enable-precise-memory-info", "--autoplay-policy=no-user-gesture-required", ...extraArgs],
});
const results = [];
for (const clip of clips) {
  const entry = { clip, v1: null, v2: {}, verification: [] };
  // Fresh page per engine so heap and model state do not leak between runs.
  for (const engine of ["v1", "v2"]) {
    const page = await browser.newPage();
    if (process.env.BENCH_NO_WEBGL === "1") {
      // Hide WebGL so MediaPipe's GPU delegate fails and the app takes its own CPU fallback.
      await page.addInitScript(() => {
        for (const proto of [HTMLCanvasElement.prototype, globalThis.OffscreenCanvas?.prototype].filter(Boolean)) {
          const original = proto.getContext;
          proto.getContext = function (type, ...rest) {
            return /webgl/i.test(String(type)) ? null : original.call(this, type, ...rest);
          };
        }
      });
    }
    page.on("pageerror", (e) => console.error(`[${clip.id}/${engine}] pageerror`, e.message));
    await page.goto(origin + "/");
    await page.waitForFunction(() => Boolean(window.__vantaBench));
    const url = `${origin}/clips/${encodeURIComponent(clip.id)}`;
    const name = path.basename(clipById.get(clip.id));
    if (engine === "v1") {
      entry.v1 = await page.evaluate(
        ([u, n, m, a]) => window.__vantaBench.runV1(u, n, m, a),
        [url, name, clip.movementId, clip.cameraAngle]
      );
    } else {
      // BENCH_TIERS overrides the clip's tiers; BENCH_LOOP_BUDGET_MS lifts the 35 s loop budget
      // (coverage runs on slow CI machines only; latency from such runs is not representative).
      const tiers = process.env.BENCH_TIERS ? process.env.BENCH_TIERS.split(",") : (clip.tiers ?? ["mid"]);
      const loopBudgetMs = Number(process.env.BENCH_LOOP_BUDGET_MS) || null;
      for (const tier of tiers) {
        entry.v2[tier] = await page.evaluate(
          ([u, n, m, a, e, t, b]) => window.__vantaBench.runV2(u, n, m, a, e, t, b),
          [url, name, clip.movementId, clip.cameraAngle, clip.exerciseType ?? null, tier, loopBudgetMs]
        );
      }
      const session = await page.evaluate(() => window.__vantaBench.lastSession());
      if (session) fs.writeFileSync(path.join(outDir, "sessions", `${clip.id}.json`), JSON.stringify(session));
      const frames = await page.evaluate(() => window.__vantaBench.renderVerification());
      for (const f of frames) {
        const file = `${clip.id}-${f.role}-${Math.round(f.timestampMs)}ms.png`;
        fs.writeFileSync(path.join(outDir, "frames", file), Buffer.from(f.dataUrl.split(",")[1], "base64"));
        entry.verification.push({ role: f.role, timestampMs: f.timestampMs, presentedMs: f.presentedMs, file });
      }
    }
    await page.close();
  }
  results.push(entry);
  console.log(`done ${clip.id}`);
}
const chromiumVersion = browser.version();
await browser.close();
server.close();
fs.writeFileSync(
  path.join(outDir, "results.json"),
  JSON.stringify({ chromium: chromiumVersion, extraArgs, noWebgl: process.env.BENCH_NO_WEBGL === "1", loopBudgetMs: Number(process.env.BENCH_LOOP_BUDGET_MS) || null, results }, null, 2)
);
console.log(`wrote ${path.join(outDir, "results.json")}`);
