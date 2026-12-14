/**
 * Where a recording's sound sits relative to its picture (Vanta V2, game results).
 *
 * Reads each track's edit list from an MP4 / MOV file: an empty edit delays a track,
 * and a media start skips encoder priming. Browsers differ in whether their audio
 * decoder applies the media start, so it is reported as an alignment uncertainty rather
 * than silently trusted. Pure: bytes in, numbers out. Never throws.
 */

export interface TrackTiming {
  handler: "vide" | "soun" | string;
  mediaTimescale: number;
  /** Total empty edits before the track starts, ms on the presentation clock. */
  emptyEditMs: number;
  /** Media time where presentation starts (encoder priming), ms. */
  mediaStartMs: number;
}

export interface AudioVideoAlignment {
  /** Add to a time on the decoded audio's clock to get the video's clock. */
  offsetMs: number;
  /** ± ms the offset may be wrong by, from priming the decoder may or may not have trimmed. */
  uncertaintyMs: number;
  basis: string;
}

const u32 = (b: Uint8Array, o: number) => (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0;
const i32 = (b: Uint8Array, o: number) => u32(b, o) | 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) * 0x1_0000_0000 + u32(b, o + 4);
const i64 = (b: Uint8Array, o: number) => {
  const hi = i32(b, o);
  return hi * 0x1_0000_0000 + u32(b, o + 4);
};
const typeAt = (b: Uint8Array, o: number) => String.fromCharCode(b[o + 4] ?? 0, b[o + 5] ?? 0, b[o + 6] ?? 0, b[o + 7] ?? 0);

interface Box {
  type: string;
  start: number;
  body: number;
  end: number;
}

function children(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let p = from;
  while (p + 8 <= to) {
    let size = u32(b, p);
    let header = 8;
    if (size === 1) {
      if (p + 16 > to) break;
      size = u64(b, p + 8);
      header = 16;
    } else if (size === 0) {
      size = to - p;
    }
    if (size < header || p + size > to) break;
    out.push({ type: typeAt(b, p), start: p, body: p + header, end: p + size });
    p += size;
  }
  return out;
}

const child = (b: Uint8Array, box: Box, type: string) => children(b, box.body, box.end).find((c) => c.type === type) ?? null;

/** Every track's timing, or [] when the file can't be read as MP4 / MOV. */
export function readTrackTimings(bytes: Uint8Array): TrackTiming[] {
  try {
    const moov = children(bytes, 0, bytes.length).find((x) => x.type === "moov");
    if (!moov) return [];
    const mvhd = child(bytes, moov, "mvhd");
    if (!mvhd) return [];
    const mv = bytes[mvhd.body] ?? 0;
    const movieTimescale = u32(bytes, mvhd.body + (mv === 1 ? 20 : 12));
    if (!movieTimescale) return [];
    const out: TrackTiming[] = [];
    for (const trak of children(bytes, moov.body, moov.end).filter((x) => x.type === "trak")) {
      const mdia = child(bytes, trak, "mdia");
      if (!mdia) continue;
      const hdlr = child(bytes, mdia, "hdlr");
      const mdhd = child(bytes, mdia, "mdhd");
      if (!hdlr || !mdhd) continue;
      const handler = typeAt(bytes, hdlr.body + 4);
      const mdv = bytes[mdhd.body] ?? 0;
      const mediaTimescale = u32(bytes, mdhd.body + (mdv === 1 ? 20 : 12));
      if (!mediaTimescale) continue;
      let emptyEditMs = 0;
      let mediaStartMs = 0;
      const edts = child(bytes, trak, "edts");
      const elst = edts ? child(bytes, edts, "elst") : null;
      if (elst) {
        const v = bytes[elst.body] ?? 0;
        const count = u32(bytes, elst.body + 4);
        let p = elst.body + 8;
        const entry = v === 1 ? 20 : 12;
        for (let i = 0; i < count && p + entry <= elst.end; i++, p += entry) {
          const segment = v === 1 ? u64(bytes, p) : u32(bytes, p);
          const mediaTime = v === 1 ? i64(bytes, p + 8) : i32(bytes, p + 4);
          if (mediaTime === -1) {
            emptyEditMs += (segment / movieTimescale) * 1000;
            continue;
          }
          mediaStartMs = (mediaTime / mediaTimescale) * 1000;
          break;
        }
      }
      out.push({ handler, mediaTimescale, emptyEditMs, mediaStartMs });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Offset from the decoded audio's clock to the video's clock (the presentation clock the
 * player and the pose samples use). Assumes the decoder drops the sound's empty edit and
 * trims the media start; the media start is reported as the uncertainty because not every
 * browser trims it.
 */
export function audioVideoAlignment(bytes: Uint8Array): AudioVideoAlignment {
  const tracks = readTrackTimings(bytes);
  const video = tracks.find((t) => t.handler === "vide");
  const audio = tracks.find((t) => t.handler === "soun");
  if (!video || !audio) return { offsetMs: 0, uncertaintyMs: 50, basis: "No track timing found in the file; sound assumed to start with the picture (±50 ms)." };
  // The video's clock is the presentation clock, so only the sound's own delay moves it.
  const offsetMs = audio.emptyEditMs;
  const uncertaintyMs = Math.max(5, Math.round(audio.mediaStartMs));
  return {
    offsetMs: Math.round(offsetMs * 10) / 10,
    uncertaintyMs,
    basis: `From the file's edit lists; ±${uncertaintyMs} ms for encoder priming the browser may not trim.`,
  };
}
