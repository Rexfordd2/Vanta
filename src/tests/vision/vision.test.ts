import { describe, expect, it } from "vitest";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { scoreMeasurement } from "@/lib/scoring-v2";
import { parseStoredPoseSamples } from "@/lib/capture/pose-sidecar-contract";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import {
  ANNOTATION_MAX_CHARS,
  DEFAULT_LAYERS,
  EXPORT_PRESETS,
  HUD_MODE_LABELS,
  MAX_EXPORT_OUTPUT_MS,
  VISION_STATUS,
  addAnnotation,
  annotationsAt,
  anglesForProfile,
  buildHud,
  buildScene,
  checkTimelineAlignment,
  containRect,
  criterionStatus,
  deviations,
  drawHudPanel,
  drawSceneOverlay,
  drawTimelineStrip,
  exportLayout,
  hudModeFor,
  layerAvailability,
  movementPath,
  muxH264,
  planExport,
  poseAt,
  prepareScene,
  project,
  readAngles,
  removeAnnotation,
  stepObserved,
  timelineMarkers,
  unproject,
  visionSourceFromPoseSamples,
  visionSourceFromSession,
  type Ctx2D,
  type HudMode,
  type VisionSource,
} from "@/lib/vision";
import { buildStoredVision, sessionFromPoseSamples } from "@/lib/vision/stored";
import { decodeTiming } from "@/lib/vision/mp4-muxer";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";

const NOW = () => new Date("2026-12-13T00:00:00.000Z");
const profile = (id: string) => {
  const p = PROFILES_BY_ID.get(id);
  if (!p) throw new Error(`missing profile ${id}`);
  return p;
};

function squatDepth(ascents: number[]) {
  const keys: Array<[number, number]> = [[0, 0]];
  let t = 500;
  keys.push([t, 0]);
  for (const up of ascents) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
    t += 1500 + up + 700;
    keys.push([t, 0]);
  }
  return { depth: keyed(keys), end: t };
}
const squatPose = (d: number): BodyPose => ({ ankle: { x: 400, y: 1700 }, shin: 30 * d, thigh: 80 * d, trunk: 30 * d });

const { depth, end } = squatDepth([800, 1000, 1200]);
const squatSession = buildSession(times(0, end, 30), (t) => squatPose(depth(t)));
const squatProfile = profile("just-lift.squat-tempo-control");
const squatRecord = measureSession(squatSession, squatProfile, {}, NOW);
const squatScore = scoreMeasurement(squatRecord);

function simpleSource(ts: number[], fps = 30, durationMs = 2000): VisionSource {
  const frames: LandmarkFrame[] = ts.map((t, i) => ({ frameIndex: i, timestampMs: t, landmarks: { nose: { x: 0.5, y: 0.2, visibility: 0.9 } } }));
  return visionSourceFromPoseSamples(frames, { displayWidth: 1080, displayHeight: 1920, durationMs, sourceFrameRateHz: fps });
}

// ── Geometry ──────────────────────────────────────────────────────────────────

describe("coordinates and layouts", () => {
  it("fits video inside a box without cropping and maps points both ways", () => {
    const r = containRect(1080, 1920, { x: 0, y: 0, w: 1920, h: 1080 });
    expect(r.h).toBeCloseTo(1080);
    expect(r.w).toBeCloseTo(607.5);
    expect(r.x).toBeCloseTo((1920 - 607.5) / 2);
    const p = { x: 0.3, y: 0.7 };
    const back = unproject(project(p, r), r)!;
    expect(back.x).toBeCloseTo(0.3);
    expect(back.y).toBeCloseTo(0.7);
    expect(unproject({ x: 0, y: 0 }, r)!.x).toBeLessThan(0);
    expect(unproject({ x: 0, y: 0 }, { x: 0, y: 0, w: 0, h: 10 })).toBeNull();
  });

  it("gives each export size the exact pixels and keeps video, readout and timeline apart", () => {
    expect(EXPORT_PRESETS.social_portrait).toMatchObject({ width: 1080, height: 1350 });
    expect(EXPORT_PRESETS.vertical).toMatchObject({ width: 1080, height: 1920 });
    expect(EXPORT_PRESETS.landscape).toMatchObject({ width: 1920, height: 1080 });
    for (const preset of Object.values(EXPORT_PRESETS)) {
      for (const [w, h] of [
        [1080, 1920],
        [1920, 1080],
        [720, 720],
      ]) {
        const l = exportLayout(preset, w, h);
        const overlap = (a: typeof l.video, b: typeof l.hud) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap(l.video, l.hud)).toBe(false);
        expect(overlap(l.video, l.timeline)).toBe(false);
        expect(l.video.w / l.video.h).toBeCloseTo(w / h, 2);
        for (const r of [l.video, l.hud, l.timeline]) {
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(preset.width + 0.01);
          expect(r.y + r.h).toBeLessThanOrEqual(preset.height + 0.01);
        }
      }
    }
  });
});

// ── Pose lookup ─────────────────────────────────────────────────────────────

describe("pose at a media time", () => {
  const src = simpleSource([0, 33, 67, 100, 400, 433]);

  it("returns the observed frame within half a source frame", () => {
    const m = poseAt(src, 34);
    expect(m.kind).toBe("exact");
    if (m.kind === "exact") expect(m.frame.tMs).toBe(33);
  });

  it("never invents a pose inside a gap in the capture", () => {
    const m = poseAt(src, 250);
    expect(m).toEqual({ kind: "none", reason: "gap" });
    // Near the edge of the gap it holds the nearest real sample, and says so.
    const near = poseAt(src, 140);
    expect(near.kind).toBe("nearest");
    if (near.kind === "nearest") {
      expect(near.frame.tMs).toBe(100);
      expect(near.offsetMs).toBe(-40);
    }
  });

  it("returns the same landmarks as the sample, not a blend", () => {
    const blend = buildSession([0, 100], (t) => squatPose(t / 100));
    const s = visionSourceFromSession(blend);
    const m = poseAt(s, 55);
    expect(m.kind).toBe("nearest");
    if (m.kind === "nearest") expect(m.frame).toBe(s.frames[1]);
  });

  it("reports times outside the capture and an empty capture", () => {
    expect(poseAt(src, 1500)).toEqual({ kind: "none", reason: "outside_capture" });
    expect(poseAt(simpleSource([]), 10)).toEqual({ kind: "none", reason: "no_frames" });
  });

  it("steps between observed samples only", () => {
    expect(stepObserved(src, 100, 1)).toBe(400);
    expect(stepObserved(src, 400, -1)).toBe(100);
    expect(stepObserved(src, 433, 1)).toBeNull();
  });

  it("turns overlays off when the samples don't belong to the video", () => {
    expect(checkTimelineAlignment(src, 2000)).toEqual({ ok: true });
    expect(checkTimelineAlignment(src, 300).ok).toBe(false);
    expect(checkTimelineAlignment(src, 5000).ok).toBe(false);
    expect(checkTimelineAlignment(src, Number.NaN).ok).toBe(false);
  });

  it("drops duplicate and unsorted samples", () => {
    const s = simpleSource([100, 0, 100, 50]);
    expect(s.frames.map((f) => f.tMs)).toEqual([0, 50, 100]);
    expect(s.medianIntervalMs).toBe(50);
  });
});

// ── Readings ──────────────────────────────────────────────────────────────────

describe("angles and paths", () => {
  it("picks angles that fit the movement", () => {
    expect(anglesForProfile(squatProfile)).toEqual(["knee", "hip", "trunk"]);
    expect(anglesForProfile(null)).toEqual(["knee", "hip", "trunk"]);
    expect(anglesForProfile({ family: "device_clock" } as never)).toEqual([]);
  });

  it("reads the same knee angle from a portrait and a landscape clip", () => {
    const pose = squatPose(1);
    const portrait = visionSourceFromSession(buildSession([0], () => pose, { width: 1080, height: 1920 }));
    const landscape = visionSourceFromSession(buildSession([0], () => pose, { width: 1920, height: 1920 }));
    const a = readAngles(portrait.frames[0], { width: 1080, height: 1920 }, ["knee"])[0];
    const b = readAngles(landscape.frames[0], { width: 1920, height: 1920 }, ["knee"])[0];
    expect(a.deg).toBeCloseTo(b.deg, 3);
    // Shin 30° forward and thigh 80° back: knee interior angle 180 − 110 = 70°.
    expect(a.deg).toBeCloseTo(70, 0);
  });

  it("breaks a movement path where samples are missing", () => {
    const ts = [...times(0, 500, 30), ...times(1000, 1500, 30)];
    const s = visionSourceFromSession(buildSession(ts, (t) => squatPose(depth(t))));
    const segs = movementPath(s, "hip_centre", 1500, 2000);
    expect(segs.length).toBe(2);
    expect(segs[0][segs[0].length - 1].tMs).toBeLessThanOrEqual(500);
    expect(segs[1][0].tMs).toBeGreaterThanOrEqual(1000);
  });
});

// ── Status colours ────────────────────────────────────────────────────────────

describe("status colours", () => {
  it("pairs every colour with its own symbol and words", () => {
    const styles = Object.values(VISION_STATUS);
    expect(new Set(styles.map((s) => s.symbol)).size).toBe(styles.length);
    expect(new Set(styles.map((s) => s.label)).size).toBe(styles.length);
    expect(new Set(styles.map((s) => s.color)).size).toBe(styles.length);
  });

  it("maps criterion results to statuses", () => {
    expect(criterionStatus({ status: "met", withinErrorBand: false })).toBe("within");
    expect(criterionStatus({ status: "met", withinErrorBand: false }, { isPrimaryCorrection: true })).toBe("attention");
    expect(criterionStatus({ status: "not_met", withinErrorBand: false })).toBe("outside");
    expect(criterionStatus({ status: "not_met", withinErrorBand: true })).toBe("attention");
    expect(criterionStatus({ status: "unavailable", withinErrorBand: false })).toBe("unavailable");
  });
});

// ── Record layers ─────────────────────────────────────────────────────────────

describe("deviations and markers from the measurement", () => {
  it("places each deviation at a measured moment inside the clip", () => {
    const devs = deviations(squatRecord, squatScore);
    for (const d of devs) {
      expect(d.tMs).toBeGreaterThanOrEqual(0);
      expect(d.tMs).toBeLessThanOrEqual(end);
      expect(d.text.length).toBeGreaterThan(0);
    }
    const markers = timelineMarkers(squatRecord, devs);
    expect(markers.filter((m) => m.kind === "rep")).toHaveLength(3);
  });

  it("has nothing to show without a record", () => {
    expect(deviations(null, null)).toEqual([]);
    expect(timelineMarkers(null)).toEqual([]);
  });
});

// ── Readouts ──────────────────────────────────────────────────────────────────

describe("mode readouts", () => {
  const modes = Object.keys(HUD_MODE_LABELS) as HudMode[];

  it("builds every mode with no data and marks the values not measured", () => {
    for (const mode of modes) {
      const hud = buildHud({ mode, tMs: 0, record: null, score: null, deviations: [] });
      expect(hud.title).toBe(HUD_MODE_LABELS[mode]);
      expect(hud.lines.length).toBeGreaterThan(0);
      expect(hud.lines.some((l) => l.status === "unavailable")).toBe(true);
    }
  });

  it("never shows bar speed for Just Lift", () => {
    const hud = buildHud({ mode: "just-lift", tMs: 2000, record: squatRecord, score: squatScore, deviations: [] });
    const speed = hud.lines.find((l) => /speed/i.test(l.label));
    expect(speed?.status).toBe("unavailable");
    expect(speed?.value).toMatch(/validated bar tracker/);
    expect(hud.lines.find((l) => l.label === "Tempo")?.value).toMatch(/s down/);
  });

  it("times React from the game clock with no skeleton", () => {
    const hud = buildHud({
      mode: "react",
      tMs: 0,
      record: null,
      score: null,
      deviations: [],
      reactRounds: [
        { status: "valid", delayMs: 1200, reactionMs: 250 },
        { status: "false_start", delayMs: 900 },
        { status: "valid", delayMs: 1500, reactionMs: 300 },
      ] as never,
    });
    expect(hud.footnote).toMatch(/No camera skeleton/);
    expect(hud.lines.map((l) => l.value).join(" ")).toMatch(/250/);
    expect(layerAvailability({ source: null, record: null, mode: "react" }).find((l) => l.id === "skeleton")?.unavailable).toBeTruthy();
  });

  it("measures Beat Drop sync against the nearest beat", () => {
    const bottom = squatRecord.events.find((e) => e.kind === "rep_bottom")!;
    const onBeat = buildHud({ mode: "beat-drop", tMs: bottom.timestampMs + 10, record: squatRecord, score: squatScore, deviations: [], beats: [bottom.timestampMs + 40] });
    const offBeat = buildHud({ mode: "beat-drop", tMs: bottom.timestampMs + 10, record: squatRecord, score: squatScore, deviations: [], beats: [bottom.timestampMs + 400] });
    const sync = (h: typeof onBeat) => h.lines.find((l) => /sync|beat/i.test(l.label) && l.status && l.status !== "unavailable");
    expect(sync(onBeat)?.status).toBe("within");
    expect(sync(offBeat)?.status).toBe("outside");
  });

  it("chooses the readout from the game", () => {
    expect(hudModeFor({ arenaGame: "react" })).toBe("react");
    expect(hudModeFor({ arenaGame: "flight-broad-jump" })).toBe("flight");
    expect(hudModeFor({ gameModeId: "just-lift" })).toBe("just-lift");
    expect(hudModeFor({ vantaTrials: true, arenaGame: "react" })).toBe("vanta-trials");
    expect(hudModeFor({})).toBe("core");
  });
});

// ── Scene ─────────────────────────────────────────────────────────────────────

describe("overlay scene", () => {
  const source = visionSourceFromSession(squatSession);
  const base = { source, record: squatRecord, score: squatScore, mode: "core" as HudMode, layers: { ...DEFAULT_LAYERS }, angleIds: anglesForProfile(squatProfile) };

  it("draws the skeleton and angles on an observed frame", () => {
    const s = buildScene(base, 1000);
    expect(s.pose).toBe("exact");
    expect(s.primitives.some((p) => p.kind === "segment")).toBe(true);
    expect(s.primitives.some((p) => p.kind === "label" && /°/.test(p.text))).toBe(true);
  });

  it("draws no pose where none was observed, and says so", () => {
    const sparse = visionSourceFromSession(buildSession([0, 33, 2000], (t) => squatPose(depth(t))));
    const s = buildScene({ ...base, source: sparse }, 1000);
    expect(s.pose).toBe("none");
    expect(s.primitives.filter((p) => p.kind === "segment" || p.kind === "point")).toHaveLength(0);
    expect(s.banners.some((b) => b.status === "unavailable")).toBe(true);
  });

  it("draws a nearby sample gray with angles hidden", () => {
    const s0 = visionSourceFromSession(buildSession([0, 100], (t) => squatPose(t / 100)));
    const s = buildScene({ ...base, source: s0 }, 40);
    expect(s.pose).toBe("nearest");
    expect(s.primitives.some((p) => p.kind === "label" && /°/.test(p.text))).toBe(false);
    expect(s.primitives.filter((p) => p.kind === "segment").every((p) => p.kind === "segment" && p.dashed)).toBe(true);
    expect(s.banners.some((b) => /angles hidden/.test(b.text))).toBe(true);
  });

  it("draws a body that's partly out of frame gray and unmeasured", () => {
    const partial = visionSourceFromSession(buildSession([0, 33, 67], () => squatPose(0.5), { partial: () => true }));
    const s = buildScene({ ...base, source: partial }, 33);
    expect(s.primitives.some((p) => p.kind === "label" && /°/.test(p.text))).toBe(false);
    expect(s.banners.some((b) => /out of frame/.test(b.text))).toBe(true);
  });

  it("never offers equipment paths", () => {
    const eq = layerAvailability(base).find((l) => l.id === "equipment");
    expect(eq?.unavailable).toMatch(/No validated bar/);
    const s = buildScene({ ...base, layers: { ...DEFAULT_LAYERS, equipment: true } }, 1000);
    expect(s.primitives.length).toBe(buildScene(base, 1000).primitives.length);
  });

  it("shows a note only while it's on screen", () => {
    const { list } = addAnnotation([], { tMs: 1000, durationMs: 2000, text: "Chest up here", author: "coach" }, end);
    const on = buildScene({ ...base, annotations: list }, 1500);
    const off = buildScene({ ...base, annotations: list }, 3500);
    expect(on.banners.some((b) => /Chest up/.test(b.text))).toBe(true);
    expect(off.banners.some((b) => /Chest up/.test(b.text))).toBe(false);
  });

  it("reuses prepared markers", () => {
    const prepared = prepareScene(base);
    expect(buildScene({ ...base, prepared }, 1000).markers).toBe(prepared.markers);
  });
});

// ── Notes ─────────────────────────────────────────────────────────────────────

describe("coach notes", () => {
  it("validates, sorts and removes notes", () => {
    expect(addAnnotation([], { tMs: 0, durationMs: 1000, text: "  ", author: "coach" }, 5000).error).toBe("empty");
    expect(addAnnotation([], { tMs: 0, durationMs: 1000, text: "x".repeat(ANNOTATION_MAX_CHARS + 1), author: "coach" }, 5000).error).toBe("too_long");
    expect(addAnnotation([], { tMs: 6000, durationMs: 1000, text: "late", author: "coach" }, 5000).error).toBe("outside_clip");
    let { list } = addAnnotation([], { tMs: 3000, durationMs: 1000, text: "b", author: "coach" }, 5000);
    ({ list } = addAnnotation(list, { tMs: 1000, durationMs: 1000, text: "a", author: "athlete" }, 5000));
    expect(list.map((n) => n.text)).toEqual(["a", "b"]);
    expect(annotationsAt(list, 3500).map((n) => n.text)).toEqual(["b"]);
    expect(removeAnnotation(list, list[0].id).map((n) => n.text)).toEqual(["b"]);
  });
});

// ── Export plan ───────────────────────────────────────────────────────────────

describe("export timing", () => {
  it("keeps the clip's own length by default", () => {
    const p = planExport(3000, { sourceFps: 30 });
    expect(p.fps).toBe(30);
    expect(p.sourceTimesMs).toHaveLength(90);
    expect(p.outputDurationMs).toBeCloseTo(3000);
    expect(p.sourceTimesMs[0]).toBeCloseTo(1000 / 60);
    expect(p.outputTimesUs[1]).toBe(33333);
  });

  it("caps the frame rate at 30 and trims a highlight", () => {
    const p = planExport(10_000, { sourceFps: 60, range: { startMs: 2000, endMs: 4000 } });
    expect(p.fps).toBe(30);
    expect(p.outputDurationMs).toBeCloseTo(2000);
    expect(p.sourceTimesMs[0]).toBeGreaterThan(2000);
    expect(p.sourceTimesMs[p.sourceTimesMs.length - 1]).toBeLessThan(4000);
  });

  it("stretches slow motion while drawing each overlay at the source moment shown", () => {
    const p = planExport(2000, { sourceFps: 30, speed: 0.5 });
    expect(p.outputDurationMs).toBeCloseTo(4000);
    expect(p.sourceTimesMs).toHaveLength(120);
    expect(p.sourceTimesMs[119]).toBeLessThan(2000);
    expect(p.sourceTimesMs[1] - p.sourceTimesMs[0]).toBeCloseTo(1000 / 60);
  });

  it("refuses an export longer than 90 seconds or an empty range", () => {
    expect(() => planExport(MAX_EXPORT_OUTPUT_MS + 1000)).toThrow(/90 seconds/);
    expect(() => planExport(60_000, { speed: 0.5 })).toThrow(/90 seconds/);
    expect(() => planExport(3000, { range: { startMs: 2000, endMs: 2000 } })).toThrow(/empty/);
  });
});

// ── MP4 writer ────────────────────────────────────────────────────────────────

function boxes(bytes: Uint8Array, from = 0, to = bytes.length): Array<{ type: string; start: number; size: number }> {
  const out: Array<{ type: string; start: number; size: number }> = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = from;
  while (i + 8 <= to) {
    const size = dv.getUint32(i);
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    out.push({ type, start: i, size });
    if (size < 8) break;
    i += size;
  }
  return out;
}

describe("mp4 writer", () => {
  const avcC = Uint8Array.from([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x28, 1, 0, 2, 0x68, 0xee]);
  const sample = (i: number, key: boolean, ptsFrame = i) => ({ data: Uint8Array.from([0, 0, 0, 2, key ? 0x65 : 0x41, i]), timestampUs: Math.round((ptsFrame * 1e6) / 30), durationUs: 33333, keyframe: key });

  it("orders decode times and composition offsets for B-frames", () => {
    // Decode order I P B B with presentation 0 3 1 2.
    const t = decodeTiming([0, 3000, 1000, 2000]);
    expect(t.delay).toBe(1000);
    expect(t.dts).toEqual([-1000, 0, 1000, 2000]);
    expect(t.ctts).toEqual([1000, 3000, 0, 0]);
    // Every frame is decoded no later than it's shown, in strictly rising decode order.
    [0, 3000, 1000, 2000].forEach((pts, i) => expect(t.dts[i]).toBeLessThanOrEqual(pts));
    for (let i = 1; i < t.dts.length; i++) expect(t.dts[i]).toBeGreaterThan(t.dts[i - 1]);
    expect(decodeTiming([0, 1000, 2000])).toEqual({ dts: [0, 1000, 2000], ctts: [0, 0, 0], delay: 0 });
  });

  it("writes a fast-start file with the index before the media", () => {
    const out = muxH264({ width: 1080, height: 1350, avcC }, [sample(0, true), sample(1, false), sample(2, false)]);
    const top = boxes(out.bytes).map((b) => b.type);
    expect(top).toEqual(["ftyp", "moov", "mdat"]);
    expect(out.frameCount).toBe(3);
    expect(out.durationUs).toBeCloseTo(100_000, -2);
    const total = boxes(out.bytes).reduce((s, b) => s + b.size, 0);
    expect(total).toBe(out.bytes.length);
  });

  it("refuses to write without frames or without a keyframe first", () => {
    expect(() => muxH264({ width: 2, height: 2, avcC }, [])).toThrow();
    expect(() => muxH264({ width: 2, height: 2, avcC }, [sample(0, false)])).toThrow();
  });
});

// ── Stored clips ─────────────────────────────────────────────────────────────

describe("stored clips", () => {
  const legacy: LandmarkFrame[] = squatSession.frames.map((f, i) => ({ frameIndex: i, timestampMs: Math.round(f.timestampMs), landmarks: f.landmarks as LandmarkFrame["landmarks"] }));
  const video = { displayWidth: 1080, displayHeight: 1920, durationMs: end, sourceFrameRateHz: null };

  it("rebuilds a measurement from saved pose samples", () => {
    const session = sessionFromPoseSamples(legacy, video, "side");
    expect(session.frames).toHaveLength(legacy.length);
    expect(session.declaredView).toBe("sagittal");
    const v = buildStoredVision({ frames: legacy, cameraAngle: "side", challengeId: "just-lift-squat-tempo-control" }, video);
    expect(v.profile?.id).toBe("just-lift.squat-tempo-control");
    expect(v.record?.reps).toHaveLength(3);
    expect(v.source.origin).toBe("saved_pose_samples");
  });

  it("skips measurement when the movement isn't known", () => {
    const v = buildStoredVision({ frames: legacy }, video);
    expect(v.record).toBeNull();
    expect(v.source.frames.length).toBe(legacy.length);
  });

  it("rejects saved samples that are broken, empty, too big or out of order", () => {
    const good = JSON.stringify(legacy.slice(0, 3));
    expect(parseStoredPoseSamples(good)).toHaveLength(3);
    expect(parseStoredPoseSamples("not json")).toBeNull();
    expect(parseStoredPoseSamples("[]")).toBeNull();
    expect(parseStoredPoseSamples(good, 10)).toBeNull();
    expect(parseStoredPoseSamples(JSON.stringify([legacy[2], legacy[1]]))).toBeNull();
    expect(parseStoredPoseSamples(JSON.stringify([{ frameIndex: 0, timestampMs: "x", landmarks: {} }]))).toBeNull();
  });
});

// ── Drawing ───────────────────────────────────────────────────────────────────

function mockCtx() {
  const calls: string[] = [];
  const texts: string[] = [];
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === "measureText") return (t: string) => ({ width: t.length * 7 });
      if (prop === "fillText") return (t: string) => texts.push(t);
      return (...args: unknown[]) => calls.push(`${prop}(${args.length})`);
    },
    set(target, prop: string, v) {
      target[prop] = v;
      return true;
    },
  };
  return { ctx: new Proxy({} as Record<string, unknown>, handler) as unknown as Ctx2D, calls, texts };
}

describe("drawing", () => {
  it("draws the overlay, readout and timeline with symbols beside colours", () => {
    const source = visionSourceFromSession(squatSession);
    const prepared = prepareScene({ record: squatRecord, score: squatScore });
    const sparse = visionSourceFromSession(buildSession([0, 33, 3000], (t) => squatPose(depth(t))));
    const scene = buildScene({ source: sparse, record: squatRecord, score: squatScore, mode: "core", layers: DEFAULT_LAYERS, angleIds: ["knee"], prepared }, 1000);
    const { ctx, texts } = mockCtx();
    drawSceneOverlay(ctx, scene, { x: 0, y: 0, w: 1080, h: 1920 });
    drawHudPanel(ctx, scene.hud, { x: 0, y: 1500, w: 1080, h: 400 });
    drawTimelineStrip(ctx, prepared.markers, end, 1000, { x: 0, y: 1450, w: 1080, h: 40 });
    expect(texts.some((t) => t.includes(VISION_STATUS.unavailable.symbol))).toBe(true);
    expect(texts.some((t) => t.includes(scene.hud.title.toUpperCase()))).toBe(true);
    expect(source.frames.length).toBeGreaterThan(0);
  });
});
