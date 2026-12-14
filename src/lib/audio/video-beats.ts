/**
 * Beat times read from a stored clip's own soundtrack, in the browser (Vanta V2).
 * Downloads the clip the viewer already has access to, decodes its sound on this
 * device and fits the game's beat. Nothing is uploaded or saved.
 */
import { detectBeatGrid, isBeatGrid, type BeatGrid } from "./beat-detect";
import { audioVideoAlignment, type AudioVideoAlignment } from "./mp4-track-timing";

export const MAX_BEAT_CLIP_BYTES = 80 * 1024 * 1024;

export type VideoBeatsResult =
  | { ok: true; grid: BeatGrid; alignment: AudioVideoAlignment; source: string }
  | { ok: false; reason: "too_large" | "no_audio" | "decode_failed" | "fetch_failed" | "no_beat" | "unsupported"; detail: string };

function mono(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) out[i]! += ch[i]! / buf.numberOfChannels;
  }
  return out;
}

export function beatsSourceLabel(grid: BeatGrid, alignment: AudioVideoAlignment): string {
  return `${grid.version}: ${grid.matchedOnsets} beats heard at ${grid.bpm} BPM in the clip's own sound (fit ±${grid.residualMs} ms, alignment ±${alignment.uncertaintyMs} ms)`;
}

/** Beats from bytes already in memory (an uploaded file or a fetched clip). */
export async function beatsFromVideoBytes(bytes: ArrayBuffer, targetBpm: number | null | undefined): Promise<VideoBeatsResult> {
  if (typeof window === "undefined" || typeof OfflineAudioContext === "undefined") return { ok: false, reason: "unsupported", detail: "This browser can't decode sound here." };
  if (bytes.byteLength > MAX_BEAT_CLIP_BYTES) return { ok: false, reason: "too_large", detail: "The clip is too large to read its sound on this device." };
  const alignment = audioVideoAlignment(new Uint8Array(bytes));
  let audio: AudioBuffer;
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    // decodeAudioData detaches the buffer it's given, so hand it a copy.
    audio = await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    return { ok: false, reason: "no_audio", detail: "The clip has no sound this device can read, so the beat can't be checked." };
  }
  if (!audio.length) return { ok: false, reason: "no_audio", detail: "The clip has no sound, so the beat can't be checked." };
  const grid = detectBeatGrid(mono(audio), audio.sampleRate, { targetBpm, offsetMs: alignment.offsetMs });
  if (!isBeatGrid(grid)) return { ok: false, reason: "no_beat", detail: grid.detail };
  return { ok: true, grid, alignment, source: beatsSourceLabel(grid, alignment) };
}

/** Beats from a clip URL the viewer is already allowed to play. */
export async function beatsFromVideoUrl(url: string, targetBpm: number | null | undefined, signal?: AbortSignal): Promise<VideoBeatsResult> {
  let bytes: ArrayBuffer;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return { ok: false, reason: "fetch_failed", detail: "The clip couldn't be downloaded to read its sound." };
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BEAT_CLIP_BYTES) return { ok: false, reason: "too_large", detail: "The clip is too large to read its sound on this device." };
    bytes = await res.arrayBuffer();
  } catch {
    return { ok: false, reason: "fetch_failed", detail: "The clip couldn't be downloaded to read its sound." };
  }
  return beatsFromVideoBytes(bytes, targetBpm);
}
