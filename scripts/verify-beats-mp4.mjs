#!/usr/bin/env node
// Checks beat reading from a clip's own sound against FFmpeg-made MP4s: a 60 BPM click
// track is muxed with video as AAC, with and without the sound starting late. The file's
// edit lists give the audio→video offset; FFmpeg decodes the sound the way a browser's
// decoder does (samples from the start of the media); the detected beats, moved onto the
// video's clock, must land on the true click times within the stated uncertainty.
// Needs ffmpeg/ffprobe on PATH. Writes nothing into the repo.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "vanta-beats-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, `export { detectBeatGrid, isBeatGrid } from "${join(root, "src/lib/audio/beat-detect.ts")}";\nexport { audioVideoAlignment } from "${join(root, "src/lib/audio/mp4-track-timing.ts")}";\n`);
const out = join(dir, "beats.mjs");
await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile: out, alias: { "@": join(root, "src") }, logLevel: "error" });
const { detectBeatGrid, isBeatGrid, audioVideoAlignment } = await import(pathToFileURL(out).href);

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
const RATE = 48000;

function clickWav(path, { bpm, startMs, secs }) {
  const n = RATE * secs;
  const pcm = new Int16Array(n);
  const clicks = [];
  let seed = 5;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  for (let t = startMs; t < secs * 1000 - 100; t += 60000 / bpm) {
    clicks.push(t);
    const s0 = Math.round((t / 1000) * RATE);
    for (let k = 0; k < RATE * 0.015; k++) pcm[s0 + k] = Math.round(rnd() * 20000 * Math.exp(-k / (RATE * 0.003)));
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + n * 2, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(n * 2, 40);
  writeFileSync(path, Buffer.concat([header, Buffer.from(pcm.buffer)]));
  return clicks;
}

const cases = [
  { name: "aac-in-sync", delayMs: 0, bpm: 60 },
  { name: "aac-sound-250ms-late", delayMs: 250, bpm: 60 },
  { name: "aac-72bpm-sound-120ms-late", delayMs: 120, bpm: 72 },
];

let failed = 0;
for (const c of cases) {
  const wav = join(dir, `${c.name}.wav`);
  const mp4 = join(dir, `${c.name}.mp4`);
  const clicks = clickWav(wav, { bpm: c.bpm, startMs: 500, secs: 12 });
  run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=12", "-itsoffset", String(c.delayMs / 1000), "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", mp4]);
  const bytes = new Uint8Array(readFileSync(mp4));
  const align = audioVideoAlignment(bytes);
  // Decode the sound from the start of the media, as decodeAudioData does.
  const raw = run("ffmpeg", ["-v", "error", "-i", mp4, "-map", "0:a", "-f", "f32le", "-ac", "1", "-ar", String(RATE), "-"]);
  const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const grid = detectBeatGrid(samples, RATE, { targetBpm: c.bpm, offsetMs: align.offsetMs });
  if (!isBeatGrid(grid)) {
    console.log(`FAIL ${c.name}: no beat (${grid.reason})`);
    failed++;
    continue;
  }
  const truth = clicks.map((t) => t + c.delayMs);
  const errs = grid.timestampsMs.map((b) => Math.min(...truth.map((t) => Math.abs(t - b))));
  const worst = Math.max(...errs);
  const allowed = align.uncertaintyMs + 10;
  const ok = worst <= allowed && grid.timestampsMs.length >= 8;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${c.name}: ${grid.timestampsMs.length} beats at ${grid.bpm} BPM, offset ${align.offsetMs} ms, worst error ${worst.toFixed(1)} ms (allowed ${allowed} ms)`);
}
rmSync(dir, { recursive: true, force: true });
if (failed) {
  console.log(`${failed} case(s) failed`);
  process.exit(1);
}
console.log("all cases passed");
