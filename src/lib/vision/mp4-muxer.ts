/**
 * Minimal MP4 (ISO BMFF) writer for one H.264 video track.
 *
 * Takes the length-prefixed ("avc" format) chunks WebCodecs' VideoEncoder produces, in
 * decode order, and writes a progressive MP4 with the index (moov) before the media
 * (mdat), which mobile players need to start playback without reading the whole file.
 * Frames reordered by the encoder (B-frames) get composition offsets and an edit list,
 * so the first frame still presents at time zero. No audio track.
 */

export interface Mp4Sample {
  /** Length-prefixed NAL units (4-byte lengths). */
  data: Uint8Array;
  /** Presentation timestamp, microseconds. */
  timestampUs: number;
  /** Frame duration, microseconds (used for the last frame). */
  durationUs: number;
  keyframe: boolean;
}

export interface Mp4TrackConfig {
  width: number;
  height: number;
  /** AVCDecoderConfigurationRecord (WebCodecs decoderConfig.description). */
  avcC: Uint8Array;
  /** Media timescale; 90 kHz keeps whole-number ticks for common frame rates. */
  timescale?: number;
}

const MOVIE_TIMESCALE = 1000;

class Writer {
  private chunks: Uint8Array[] = [];
  size = 0;
  bytes(b: Uint8Array | number[]) {
    const u = b instanceof Uint8Array ? b : Uint8Array.from(b);
    this.chunks.push(u);
    this.size += u.length;
  }
  u8(v: number) {
    this.bytes([v & 0xff]);
  }
  u16(v: number) {
    this.bytes([(v >>> 8) & 0xff, v & 0xff]);
  }
  u24(v: number) {
    this.bytes([(v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
  }
  u32(v: number) {
    this.bytes([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
  }
  i32(v: number) {
    this.u32(v >>> 0);
  }
  u64(v: number) {
    this.u32(Math.floor(v / 2 ** 32));
    this.u32(v >>> 0);
  }
  ascii(s: string) {
    this.bytes(Array.from(s, (c) => c.charCodeAt(0)));
  }
  zeros(n: number) {
    this.bytes(new Uint8Array(n));
  }
  out(): Uint8Array {
    const o = new Uint8Array(this.size);
    let off = 0;
    for (const c of this.chunks) {
      o.set(c, off);
      off += c.length;
    }
    return o;
  }
}

function box(type: string, ...children: Uint8Array[]): Uint8Array {
  const w = new Writer();
  const size = 8 + children.reduce((a, c) => a + c.length, 0);
  w.u32(size);
  w.ascii(type);
  for (const c of children) w.bytes(c);
  return w.out();
}

function fullBox(type: string, version: number, flags: number, body: (w: Writer) => void): Uint8Array {
  const w = new Writer();
  w.u8(version);
  w.u24(flags);
  body(w);
  return box(type, w.out());
}

const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];

export interface MuxResult {
  bytes: Uint8Array;
  durationUs: number;
  frameCount: number;
}

/** Decode timestamps and composition offsets for samples given in decode order. */
export function decodeTiming(ptsTicks: number[]): { dts: number[]; ctts: number[]; delay: number } {
  const sorted = [...ptsTicks].sort((a, b) => a - b);
  let delay = 0;
  for (let i = 0; i < ptsTicks.length; i++) delay = Math.max(delay, sorted[i] - ptsTicks[i]);
  const dts = sorted.map((p) => p - delay);
  const ctts = ptsTicks.map((p, i) => p - dts[i]);
  return { dts, ctts, delay };
}

export function muxH264(config: Mp4TrackConfig, samples: readonly Mp4Sample[]): MuxResult {
  if (samples.length === 0) throw new Error("No frames to write.");
  if (!samples[0].keyframe) throw new Error("The first frame must be a keyframe.");
  const ts = config.timescale ?? 90_000;
  const toTicks = (us: number) => Math.round((us * ts) / 1_000_000);
  const firstPts = Math.min(...samples.map((s) => s.timestampUs));
  const pts = samples.map((s) => toTicks(s.timestampUs - firstPts));
  const { dts, ctts, delay } = decodeTiming(pts);
  const durations = dts.map((d, i) => (i + 1 < dts.length ? dts[i + 1] - d : Math.max(1, toTicks(samples[i].durationUs))));
  if (durations.some((d) => d <= 0)) throw new Error("Frame timestamps must be distinct.");
  // Presentation length: last presented frame's end.
  let presEnd = 0;
  for (let i = 0; i < samples.length; i++) presEnd = Math.max(presEnd, pts[i] + toTicks(samples[i].durationUs));
  // Media time runs from the first decode time to the end of the last presented frame
  // (composition times sit `delay` ticks after presentation times).
  const mediaDuration = Math.max(dts[dts.length - 1] + delay + durations[durations.length - 1], presEnd + delay);
  const movieDuration = Math.round((presEnd * MOVIE_TIMESCALE) / ts);
  const hasCtts = ctts.some((c) => c !== 0);

  const ftyp = (() => {
    const w = new Writer();
    w.ascii("isom");
    w.u32(512);
    for (const b of ["isom", "iso2", "avc1", "mp41"]) w.ascii(b);
    return box("ftyp", w.out());
  })();

  const buildMoov = (mdatPayloadOffset: number): Uint8Array => {
    const mvhd = fullBox("mvhd", 0, 0, (w) => {
      w.u32(0);
      w.u32(0);
      w.u32(MOVIE_TIMESCALE);
      w.u32(movieDuration);
      w.u32(0x00010000);
      w.u16(0x0100);
      w.zeros(10);
      for (const m of MATRIX) w.u32(m);
      w.zeros(24);
      w.u32(2);
    });
    const tkhd = fullBox("tkhd", 0, 0x000003, (w) => {
      w.u32(0);
      w.u32(0);
      w.u32(1);
      w.u32(0);
      w.u32(movieDuration);
      w.zeros(8);
      w.u16(0);
      w.u16(0);
      w.u16(0);
      w.u16(0);
      for (const m of MATRIX) w.u32(m);
      w.u32(config.width * 0x10000);
      w.u32(config.height * 0x10000);
    });
    const elst = fullBox("elst", 0, 0, (w) => {
      w.u32(1);
      w.u32(movieDuration);
      w.u32(delay);
      w.u16(1);
      w.u16(0);
    });
    const edts = box("edts", elst);
    const mdhd = fullBox("mdhd", 0, 0, (w) => {
      w.u32(0);
      w.u32(0);
      w.u32(ts);
      w.u32(mediaDuration);
      w.u16(0x55c4); // 'und'
      w.u16(0);
    });
    const hdlr = fullBox("hdlr", 0, 0, (w) => {
      w.u32(0);
      w.ascii("vide");
      w.zeros(12);
      w.ascii("VideoHandler");
      w.u8(0);
    });
    const vmhd = fullBox("vmhd", 0, 1, (w) => w.zeros(8));
    const dref = fullBox("dref", 0, 0, (w) => {
      w.u32(1);
      w.bytes(fullBox("url ", 0, 1, () => {}));
    });
    const dinf = box("dinf", dref);
    const avc1 = (() => {
      const w = new Writer();
      w.zeros(6);
      w.u16(1);
      w.zeros(16);
      w.u16(config.width);
      w.u16(config.height);
      w.u32(0x00480000);
      w.u32(0x00480000);
      w.u32(0);
      w.u16(1);
      const name = "Vanta Vision";
      w.u8(name.length);
      w.ascii(name);
      w.zeros(31 - name.length);
      w.u16(0x0018);
      w.u16(0xffff);
      w.bytes(box("avcC", config.avcC));
      w.bytes(
        (() => {
          const p = new Writer();
          p.u32(1);
          p.u32(1);
          return box("pasp", p.out());
        })()
      );
      return box("avc1", w.out());
    })();
    const stsd = fullBox("stsd", 0, 0, (w) => {
      w.u32(1);
      w.bytes(avc1);
    });
    // stts: run-length of decode durations.
    const sttsRuns: Array<[number, number]> = [];
    for (const d of durations) {
      const last = sttsRuns[sttsRuns.length - 1];
      if (last && last[1] === d) last[0]++;
      else sttsRuns.push([1, d]);
    }
    const stts = fullBox("stts", 0, 0, (w) => {
      w.u32(sttsRuns.length);
      for (const [n, d] of sttsRuns) {
        w.u32(n);
        w.u32(d);
      }
    });
    const keys = samples.map((s, i) => (s.keyframe ? i + 1 : 0)).filter((i) => i > 0);
    const stss = fullBox("stss", 0, 0, (w) => {
      w.u32(keys.length);
      for (const k of keys) w.u32(k);
    });
    const cttsRuns: Array<[number, number]> = [];
    for (const c of ctts) {
      const last = cttsRuns[cttsRuns.length - 1];
      if (last && last[1] === c) last[0]++;
      else cttsRuns.push([1, c]);
    }
    const cttsBox = fullBox("ctts", 0, 0, (w) => {
      w.u32(cttsRuns.length);
      for (const [n, c] of cttsRuns) {
        w.u32(n);
        w.u32(c);
      }
    });
    // One chunk holding every sample.
    const stsc = fullBox("stsc", 0, 0, (w) => {
      w.u32(1);
      w.u32(1);
      w.u32(samples.length);
      w.u32(1);
    });
    const stsz = fullBox("stsz", 0, 0, (w) => {
      w.u32(0);
      w.u32(samples.length);
      for (const s of samples) w.u32(s.data.length);
    });
    const stco = fullBox("stco", 0, 0, (w) => {
      w.u32(1);
      w.u32(mdatPayloadOffset);
    });
    const stbl = box("stbl", stsd, stts, stss, ...(hasCtts ? [cttsBox] : []), stsc, stsz, stco);
    const minf = box("minf", vmhd, dinf, stbl);
    const mdia = box("mdia", mdhd, hdlr, minf);
    const trak = box("trak", tkhd, edts, mdia);
    return box("moov", mvhd, trak);
  };

  const payload = samples.reduce((a, s) => a + s.data.length, 0);
  // moov size doesn't depend on the offset value, so measure it once with a placeholder.
  const moovSize = buildMoov(0).length;
  const mdatHeader = payload + 8 > 0xffffffff ? 16 : 8;
  if (mdatHeader === 16) throw new Error("Export is too large for this writer.");
  const mdatOffset = ftyp.length + moovSize + mdatHeader;
  const moov = buildMoov(mdatOffset);

  const w = new Writer();
  w.bytes(ftyp);
  w.bytes(moov);
  w.u32(payload + 8);
  w.ascii("mdat");
  for (const s of samples) w.bytes(s.data);
  return { bytes: w.out(), durationUs: Math.round((presEnd * 1_000_000) / ts), frameCount: samples.length };
}

/** Annex B (start codes) → length-prefixed NAL units, plus the SPS/PPS seen. For tests and tools. */
export function annexBToAvcc(annexB: Uint8Array): { nals: Uint8Array[] } {
  const nals: Uint8Array[] = [];
  let i = 0;
  const n = annexB.length;
  const findStart = (from: number) => {
    for (let k = from; k + 3 <= n; k++) {
      if (annexB[k] === 0 && annexB[k + 1] === 0 && (annexB[k + 2] === 1 || (annexB[k + 2] === 0 && k + 3 < n && annexB[k + 3] === 1))) return k;
    }
    return -1;
  };
  let s = findStart(0);
  while (s >= 0) {
    i = annexB[s + 2] === 1 ? s + 3 : s + 4;
    const next = findStart(i);
    let end = next < 0 ? n : next;
    while (end > i && annexB[end - 1] === 0 && next >= 0) end--;
    nals.push(annexB.subarray(i, end));
    s = next;
  }
  return { nals };
}

/** Builds an AVCDecoderConfigurationRecord from one SPS and one PPS. */
export function buildAvcC(sps: Uint8Array, pps: Uint8Array): Uint8Array {
  const w = new Writer();
  w.u8(1);
  w.u8(sps[1]);
  w.u8(sps[2]);
  w.u8(sps[3]);
  w.u8(0xff);
  w.u8(0xe1);
  w.u16(sps.length);
  w.bytes(sps);
  w.u8(1);
  w.u16(pps.length);
  w.bytes(pps);
  return w.out();
}

export function lengthPrefix(nals: readonly Uint8Array[]): Uint8Array {
  const total = nals.reduce((a, x) => a + 4 + x.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const x of nals) {
    out[o] = (x.length >>> 24) & 0xff;
    out[o + 1] = (x.length >>> 16) & 0xff;
    out[o + 2] = (x.length >>> 8) & 0xff;
    out[o + 3] = x.length & 0xff;
    out.set(x, o + 4);
    o += 4 + x.length;
  }
  return out;
}
