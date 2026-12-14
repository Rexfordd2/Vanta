import { describe, expect, it } from "vitest";
import { audioVideoAlignment, readTrackTimings } from "@/lib/audio/mp4-track-timing";

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
function box(type: string, ...body: number[][]): number[] {
  const flat = body.flat();
  return [...be32(8 + flat.length), ...ascii(type), ...flat];
}
/** A 64-bit-size box, as large files use. */
function bigBox(type: string, ...body: number[][]): number[] {
  const flat = body.flat();
  return [...be32(1), ...ascii(type), ...be32(0), ...be32(16 + flat.length), ...flat];
}
const full = (version = 0) => [version, 0, 0, 0];
const mvhd = (timescale: number) => box("mvhd", full(), be32(0), be32(0), be32(timescale), be32(0));
const mdhd = (timescale: number) => box("mdhd", full(), be32(0), be32(0), be32(timescale), be32(0));
const hdlr = (h: string) => box("hdlr", full(), be32(0), ascii(h), be32(0), be32(0), be32(0), [0]);
const elst = (entries: Array<[number, number]>) => box("elst", full(), be32(entries.length), ...entries.map(([d, m]) => [...be32(d), ...be32(m >>> 0), ...be32(0x10000)]));
const trak = (h: string, ts: number, edits?: Array<[number, number]>) => box("trak", edits ? box("edts", elst(edits)) : [], box("mdia", mdhd(ts), hdlr(h)));

describe("MP4 track timing", () => {
  it("reads empty edits and encoder priming per track", () => {
    const file = new Uint8Array([
      ...box("ftyp", ascii("isom"), be32(0)),
      ...box("moov", mvhd(1000), trak("vide", 30000, [[5000, 0]]), trak("soun", 48000, [[60, -1], [5000, 1024]])),
    ]);
    const t = readTrackTimings(file);
    expect(t.map((x) => x.handler)).toEqual(["vide", "soun"]);
    expect(t[1]!.emptyEditMs).toBeCloseTo(60, 5);
    expect(t[1]!.mediaStartMs).toBeCloseTo(21.333, 2);
    const a = audioVideoAlignment(file);
    expect(a.offsetMs).toBe(60);
    expect(a.uncertaintyMs).toBe(21);
  });

  it("reads 64-bit box sizes", () => {
    const file = new Uint8Array(bigBox("moov", mvhd(600), trak("vide", 600), trak("soun", 44100, [[0, 2112]])));
    const a = audioVideoAlignment(file);
    expect(a.offsetMs).toBe(0);
    expect(a.uncertaintyMs).toBe(48);
  });

  it("falls back plainly when the file has no tracks it can read", () => {
    expect(readTrackTimings(new Uint8Array([1, 2, 3]))).toEqual([]);
    const a = audioVideoAlignment(new Uint8Array(box("moov", mvhd(1000), trak("vide", 600))));
    expect(a).toMatchObject({ offsetMs: 0, uncertaintyMs: 50 });
    expect(a.basis).toMatch(/No track timing/);
  });
});
