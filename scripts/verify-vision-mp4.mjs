#!/usr/bin/env node
// Checks the Vanta Vision MP4 writer against FFmpeg: encodes test patterns with libx264
// (with and without B-frames, at each export size), re-wraps the same H.264 frames with
// our writer, and requires FFmpeg to decode identical frames at identical times.
// Needs ffmpeg/ffprobe on PATH. Writes nothing into the repo.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "vanta-mp4-"));
const out = join(dir, "mux.mjs");
await build({ entryPoints: [join(root, "src/lib/vision/mp4-muxer.ts")], bundle: true, platform: "node", format: "esm", outfile: out, alias: { "@": join(root, "src") }, logLevel: "error" });
const { muxH264, annexBToAvcc, buildAvcC, lengthPrefix } = await import(pathToFileURL(out).href);

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).toString();

function framemd5(file) {
  return run("ffmpeg", ["-v", "error", "-i", file, "-map", "0:v", "-f", "framemd5", "-"])
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(",").map((s) => s.trim()))
    .map((p) => ({ pts: Number(p[2]), md5: p[5] }));
}

const cases = [
  { name: "portrait-bframes", size: "360x640", rate: 30, bf: 2 },
  { name: "portrait-nobframes", size: "360x640", rate: 30, bf: 0 },
  { name: "60fps", size: "320x240", rate: 60, bf: 3 },
  { name: "social-portrait-1080x1350", size: "1080x1350", rate: 30, bf: 2, secs: 1 },
  { name: "vertical-1080x1920", size: "1080x1920", rate: 30, bf: 2, secs: 1 },
  { name: "landscape-1920x1080", size: "1920x1080", rate: 30, bf: 2, secs: 1 },
];

let failed = 0;
for (const c of cases) {
  const ref = join(dir, `${c.name}-ref.mp4`);
  const raw = join(dir, `${c.name}.h264`);
  const mine = join(dir, `${c.name}-vanta.mp4`);
  const [w, h] = c.size.split("x").map(Number);
  run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=size=${c.size}:rate=${c.rate}`, "-t", String(c.secs ?? 3), "-c:v", "libx264", "-profile:v", "main", "-pix_fmt", "yuv420p", "-bf", String(c.bf), "-g", String(c.rate), "-x264-params", "aud=1", ref]);
  const packets = JSON.parse(run("ffprobe", ["-v", "error", "-select_streams", "v", "-show_packets", "-of", "json", ref])).packets;
  run("ffmpeg", ["-v", "error", "-y", "-i", ref, "-c", "copy", "-bsf:v", "h264_mp4toannexb", "-f", "h264", raw]);
  const { nals } = annexBToAvcc(new Uint8Array(readFileSync(raw)));
  const aus = [];
  let cur = null;
  let sps = null;
  let pps = null;
  for (const n of nals) {
    const type = n[0] & 0x1f;
    if (type === 9) {
      cur = [];
      aus.push(cur);
      continue;
    }
    if (type === 7) sps ??= n;
    if (type === 8) pps ??= n;
    cur?.push(n);
  }
  if (aus.length !== packets.length) {
    console.log(`FAIL ${c.name}: ${aus.length} access units vs ${packets.length} packets`);
    failed++;
    continue;
  }
  const frameUs = 1_000_000 / c.rate;
  const samples = aus.map((au, i) => ({
    data: lengthPrefix(au.filter((n) => ![7, 8].includes(n[0] & 0x1f))),
    timestampUs: Math.round(Number(packets[i].pts_time) * 1e6),
    durationUs: frameUs,
    keyframe: packets[i].flags.includes("K"),
  }));
  const res = muxH264({ width: w, height: h, avcC: buildAvcC(sps, pps) }, samples);
  writeFileSync(mine, res.bytes);
  const a = framemd5(ref);
  const b = framemd5(mine);
  const sameFrames = a.length === b.length && a.every((f, i) => f.md5 === b[i].md5);
  const fmt = JSON.parse(run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height,nb_frames,r_frame_rate,start_time", "-of", "json", mine]));
  const refFmt = JSON.parse(run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=start_time", "-of", "json", ref]));
  const s = fmt.streams[0];
  // Presentation times: our first frame must present at 0 and each frame at the reference's offset from its first frame.
  const tsOk = a.length === b.length && b.every((f, i) => Math.abs(f.pts - b[0].pts - (a[i].pts - a[0].pts)) <= 1);
  const startOk = Math.abs(Number(s.start_time)) < 0.0005;
  // The original duration is kept exactly: frame count × frame interval.
  const durOk = Math.abs(Number(fmt.format.duration) - b.length / c.rate) < 0.001 && Math.abs(Number(fmt.format.duration) - Number(refFmt.format.duration)) < 0.001;
  const head = Buffer.from(res.bytes.subarray(0, 64)).toString("latin1");
  const faststart = head.indexOf("moov") > 0 && head.indexOf("moov") < head.indexOf("mdat") || Buffer.from(res.bytes).toString("latin1").indexOf("moov") < Buffer.from(res.bytes).toString("latin1").indexOf("mdat");
  const ok = sameFrames && tsOk && startOk && durOk && faststart && s.codec_name === "h264" && s.width === w && s.height === h;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${c.name}: ${b.length} frames, ${s.width}x${s.height}, start ${s.start_time}s, duration ${fmt.format.duration}s, identical frames ${sameFrames}, timing ${tsOk}, index first ${faststart}`);
}
if (process.env.KEEP) console.log("kept", dir); else rmSync(dir, { recursive: true, force: true });
if (failed) {
  console.log(`${failed} case(s) failed`);
  process.exit(1);
}
console.log("all cases passed");
