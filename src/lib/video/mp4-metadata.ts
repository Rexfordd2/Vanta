/**
 * Minimal MP4 / ISO BMFF probe for duration and display dimensions without ffprobe.
 * Reads the `mvhd` and first `tkhd` in the first successful buffer (head or tail).
 */

export interface Mp4ProbeResult {
  durationMs: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
}

function readU32BE(buf: Uint8Array, o: number): number {
  return (
    ((buf[o] ?? 0) << 24) |
    ((buf[o + 1] ?? 0) << 16) |
    ((buf[o + 2] ?? 0) << 8) |
    (buf[o + 3] ?? 0)
  ) >>> 0;
}

function readU64BEAsNumber(buf: Uint8Array, o: number): number {
  const hi = readU32BE(buf, o);
  const lo = readU32BE(buf, o + 4);
  return hi * 0x1_0000_0000 + lo;
}

function findSubBox(buf: Uint8Array, type: string, start: number, end: number): number | null {
  let p = start;
  while (p + 8 <= end) {
    const size = readU32BE(buf, p);
    if (size < 8) return null;
    const typ = String.fromCharCode(
      buf[p + 4] ?? 0,
      buf[p + 5] ?? 0,
      buf[p + 6] ?? 0,
      buf[p + 7] ?? 0
    );
    if (typ === type) return p;
    p += size;
  }
  return null;
}

function parseMvhdDurationMs(buf: Uint8Array, boxStart: number): number | null {
  const version = buf[boxStart + 8] ?? 0;
  let timescale: number;
  let duration: number;
  if (version === 1) {
    timescale = readU32BE(buf, boxStart + 20);
    duration = readU64BEAsNumber(buf, boxStart + 24);
  } else {
    timescale = readU32BE(buf, boxStart + 20);
    duration = readU32BE(buf, boxStart + 24);
  }
  if (!timescale || timescale === 0) return null;
  const ms = (duration / timescale) * 1000;
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms);
}

function parseTkhdDimensions(buf: Uint8Array, boxStart: number): { w: number; h: number } | null {
  const version = buf[boxStart + 8] ?? 0;
  const fixedOff = version === 1 ? boxStart + 8 + 36 : boxStart + 8 + 12;
  const idx = fixedOff + 48;
  if (idx + 8 > boxStart + readU32BE(buf, boxStart)) return null;
  const widthFix = readU32BE(buf, idx);
  const heightFix = readU32BE(buf, idx + 4);
  const width = widthFix / 65536;
  const height = heightFix / 65536;
  if (width <= 0 || height <= 0) return null;
  return { w: Math.round(width), h: Math.round(height) };
}

function walkMoov(buf: Uint8Array, moovStart: number): Mp4ProbeResult {
  const moovSize = readU32BE(buf, moovStart);
  const moovEnd = moovStart + moovSize;
  let durationMs: number | null = null;
  let width: number | null = null;
  let height: number | null = null;

  const mvhd = findSubBox(buf, "mvhd", moovStart + 8, moovEnd);
  if (mvhd != null) {
    durationMs = parseMvhdDurationMs(buf, mvhd);
  }

  const trak = findSubBox(buf, "trak", moovStart + 8, moovEnd);
  if (trak != null) {
    const trakEnd = trak + readU32BE(buf, trak);
    const tkhd = findSubBox(buf, "tkhd", trak + 8, trakEnd);
    if (tkhd != null) {
      const dim = parseTkhdDimensions(buf, tkhd);
      if (dim) {
        width = dim.w;
        height = dim.h;
      }
    }
  }

  return { durationMs, width, height, fps: null };
}

function scanForMoov(buf: Uint8Array): Mp4ProbeResult | null {
  let p = 0;
  while (p + 8 <= buf.length) {
    const size = readU32BE(buf, p);
    if (size < 8 || p + size > buf.length) break;
    const typ = String.fromCharCode(
      buf[p + 4] ?? 0,
      buf[p + 5] ?? 0,
      buf[p + 6] ?? 0,
      buf[p + 7] ?? 0
    );
    if (typ === "moov") {
      return walkMoov(buf, p);
    }
    if (typ === "moof" || typ === "mdat") {
      p += size;
      continue;
    }
    p += size;
  }
  return null;
}

export function probeMp4Buffer(buf: Uint8Array): Mp4ProbeResult {
  const head = scanForMoov(buf);
  if (head?.durationMs != null || (head?.width != null && head?.height != null)) {
    return head;
  }
  const tail = buf.length > 2_000_000 ? buf.subarray(buf.length - 2_000_000) : buf;
  const fromTail = scanForMoov(tail);
  return fromTail ?? { durationMs: null, width: null, height: null, fps: null };
}
