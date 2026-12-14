import { describe, expect, it } from "vitest";
import {
  buildArenaSummaryReport,
  buildAssessmentReport,
  buildBeforeAfterReport,
  buildWeeklyProgressReport,
  drillsForCriterion,
  pickReportFrames,
  renderReportPdf,
  reportFileName,
  reportName,
  type ReportBlock,
  type ReportFrameImage,
  type ReportModel,
  type StoredAssessment,
} from "@/lib/reports";
import { omittedFrames, FRAME_FAILURE } from "@/lib/reports/frames";
import { jpegSize, winAnsiBytes } from "@/lib/reports/pdf/writer";
import { deepSquat, landingAssessment, REACT_ROUNDS, shallowSquat, TEST_JPEG, verticalPower, weeklyReps } from "./fixtures";

const G = "2026-12-14T18:00:00.000Z";
const SRC = "Recalculated on this device from the pose samples saved with the video.";
const automated = { provenance: "automated" as const, requiresReview: false };

const blocks = (m: ReportModel): ReportBlock[] => m.sections.flatMap((s) => s.blocks);
const block = <K extends ReportBlock["kind"]>(m: ReportModel, id: string) => blocks(m).find((b) => b.id === id) as Extract<ReportBlock, { kind: K }> | undefined;

/** Text drawn on the PDF's pages (the writer draws text as WinAnsi hex strings). */
function pdfText(bytes: Uint8Array): string {
  const src = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  for (const m of src.matchAll(/<([0-9a-f]+)> Tj/g)) out.push(Buffer.from(m[1], "hex").toString("latin1"));
  return out.join("\n");
}
const winAnsi = (s: string) => Buffer.from(winAnsiBytes(s)).toString("latin1");

function framesFor(m: ReportModel, broken = -1): ReportFrameImage[] {
  const sz = jpegSize(TEST_JPEG)!;
  return blocks(m)
    .flatMap((b) => (b.kind === "frames" ? b.frames : []))
    .map((f, i) => (i === broken ? { tMs: f.tMs, jpeg: null, failure: "This frame couldn't be read from the video on this device." } : { tMs: f.tMs, jpeg: { bytes: TEST_JPEG, ...sz } }));
}

/** Structural check of a PDF: header, every xref offset lands on its object, trailer and EOF. */
function checkPdfStructure(bytes: Uint8Array): { objects: number; pages: number } {
  const src = Buffer.from(bytes).toString("latin1");
  expect(src.startsWith("%PDF-1.4\n")).toBe(true);
  expect(src.trimEnd().endsWith("%%EOF")).toBe(true);
  const startxref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(src)?.[1]);
  expect(src.slice(startxref, startxref + 4)).toBe("xref");
  const head = /xref\s+0 (\d+)\s+/.exec(src.slice(startxref))!;
  const count = Number(head[1]);
  const table = src.slice(startxref + head[0].length).split("\n").slice(0, count);
  expect(table[0].startsWith("0000000000 65535 f")).toBe(true);
  for (let i = 1; i < count; i++) {
    const off = Number(table[i].slice(0, 10));
    expect(src.slice(off, off + `${i} 0 obj`.length)).toBe(`${i} 0 obj`);
  }
  expect(src).toMatch(/trailer\s*<<[^>]*\/Size \d+[^>]*\/Root \d+ 0 R/);
  return { objects: count - 1, pages: (src.match(/\/Type \/Page\b/g) ?? []).length };
}

const onePageSquat = () =>
  buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam Rivers", mode: "just-lift", objective: "Technique", current: shallowSquat(), previous: { ...deepSquat(), capturedAt: "2026-12-06T17:00:00.000Z" }, review: automated, sourceNote: SRC });

describe("one-page athlete report", () => {
  it("fits one page in both themes and keeps every limitation", () => {
    for (const m of [onePageSquat(), buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam Rivers", mode: "flight", current: landingAssessment(), review: { provenance: "coach_reviewed", requiresReview: false, coachNote: "Softer knees on contact." }, sourceNote: SRC })]) {
      for (const theme of ["dark", "print"] as const) {
        const r = renderReportPdf(m, { theme, frames: framesFor(m, 2) });
        expect(r.pages).toBe(1);
        expect(r.overflowed).toBe(false);
        expect(checkPdfStructure(r.bytes).pages).toBe(1);
        const text = pdfText(r.bytes);
        expect(text).toContain("MEASUREMENT LIMITATIONS");
        // Limitations wrap, so check each one's opening words.
        for (const l of m.limitations) expect(text).toContain(winAnsi(l.split(" ").slice(0, 3).join(" ")));
      }
    }
  });

  it("has the required parts: header facts, table, one chart, up to three frames, comparison, coaching", () => {
    const m = onePageSquat();
    expect(m.onePage).toBe(true);
    expect(m.header.athleteName).toBe("Sam Rivers");
    expect(m.header.movement).toBe("Squat tempo control");
    expect(m.header.objective).toBe("Technique");
    expect(m.header.confidence.label).toMatch(/\d+\/100/);
    expect(blocks(m).filter((b) => b.kind === "chart")).toHaveLength(1);
    const frames = blocks(m).find((b) => b.kind === "frames") as Extract<ReportBlock, { kind: "frames" }>;
    expect(frames.frames.length).toBeGreaterThan(0);
    expect(frames.frames.length).toBeLessThanOrEqual(3);
    expect(block<"table">(m, "previous")!.rows.length).toBeGreaterThan(0);
    const strengths = blocks(m).find((b) => b.id === "strengths") as Extract<ReportBlock, { kind: "list" }>;
    expect(strengths.items.length).toBeLessThanOrEqual(2);
    const drills = blocks(m).find((b) => b.kind === "drills") as Extract<ReportBlock, { kind: "drills" }>;
    expect(drills.drills.length).toBeLessThanOrEqual(3);
    expect(drills.reviewNote).toMatch(/No coach has approved/);
  });

  it("says what the one-page squeeze left out", () => {
    const m = onePageSquat();
    const r = renderReportPdf(m, { theme: "dark", frames: framesFor(m) });
    const text = pdfText(r.bytes);
    for (const t of r.trimmed) {
      const n = /^(\d+)/.exec(t)![1];
      expect(text).toContain(`${n} more`);
    }
  });

  it("frames come only from scored moments and are at least 300 ms apart", () => {
    const s = shallowSquat();
    const slots = pickReportFrames({ record: s.record, score: s.score, max: 3 });
    for (let i = 1; i < slots.length; i++) expect(Math.abs(slots[i].tMs - slots[i - 1].tMs)).toBeGreaterThanOrEqual(300);
    expect(pickReportFrames({ record: null, score: null })).toEqual([]);
  });
});

describe("missing data", () => {
  const empty: StoredAssessment = { repId: "x", capturedAt: null, movementLabel: "First step", record: null, score: null };
  const m = buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam", mode: "core", current: empty, review: automated, sourceNote: "No pose samples were saved with this video." });

  it("shows no score, no frames, no chart and no drills, and says why", () => {
    expect(m.header.score.value).toBeNull();
    expect(m.header.assessedAt).toBeNull();
    const frames = blocks(m).find((b) => b.kind === "frames") as Extract<ReportBlock, { kind: "frames" }>;
    expect(frames.frames).toEqual([]);
    expect(frames.empty).toBeTruthy();
    const chart = blocks(m).find((b) => b.kind === "chart") as Extract<ReportBlock, { kind: "chart" }>;
    expect(chart.series.every((s) => s.points.every((p) => p.value == null))).toBe(true);
    const drills = blocks(m).find((b) => b.kind === "drills") as Extract<ReportBlock, { kind: "drills" }>;
    expect(drills.drills).toEqual([]);
    const strengths = blocks(m).find((b) => b.id === "strengths") as Extract<ReportBlock, { kind: "list" }>;
    expect(strengths.items).toEqual([]);
    const r = renderReportPdf(m, { theme: "print" });
    expect(r.pages).toBe(1);
    expect(pdfText(r.bytes)).toContain("Date not recorded");
  });

  it("prints a failure line in place of a frame that couldn't be captured", () => {
    const s = shallowSquat();
    const model = onePageSquat();
    const frames = framesFor(model).map((f) => ({ ...f, jpeg: null, failure: FRAME_FAILURE.read }));
    const text = pdfText(renderReportPdf(model, { theme: "dark", frames }).bytes);
    expect(text).toContain(winAnsi("This frame couldn't be read"));
    expect(omittedFrames(pickReportFrames({ record: s.record, score: s.score }))[0].failure).toBe(FRAME_FAILURE.omitted);
  });

  it("gives no drills when there's no correction", () => {
    const d = deepSquat();
    const noCorrection: StoredAssessment = { ...d, score: { ...d.score!, coaching: { ...d.score!.coaching, primaryCorrection: null } } };
    const model = buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam", mode: "just-lift", current: noCorrection, review: automated, sourceNote: SRC });
    const drills = blocks(model).find((b) => b.kind === "drills") as Extract<ReportBlock, { kind: "drills" }>;
    expect(drills.drills).toEqual([]);
    const correction = block<"list">(model, "correction")!;
    expect(correction.items).toEqual([]);
    expect(correction.empty).toBeTruthy();
  });

  it("drills come from a fixed library, carry a dose, and unknown checks get none", () => {
    expect(drillsForCriterion("no.such_check")).toEqual([]);
    for (const id of ["squat.depth", "landing.knee_medial", "first_step.trunk_lean", "push_up.body_line"]) {
      const ds = drillsForCriterion(id);
      expect(ds.length).toBeGreaterThan(0);
      expect(ds.length).toBeLessThanOrEqual(3);
      for (const d of ds) expect(d.dose).toBeTruthy();
    }
  });
});

describe("data integrity", () => {
  it("never prints an email address as the name", () => {
    expect(reportName("sam@example.com")).toBe("Athlete");
    expect(reportName("  ")).toBe("Athlete");
    const m = buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "sam@example.com", mode: "just-lift", current: shallowSquat(), review: automated, sourceNote: SRC });
    const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
    expect(JSON.stringify(m)).not.toMatch(EMAIL);
    expect(pdfText(renderReportPdf(m, { theme: "dark" }).bytes)).not.toMatch(EMAIL);
    const w = buildWeeklyProgressReport({ generatedAt: G, weekEnding: "2026-12-14", title: "Team", team: true, reps: weeklyReps().map((r) => ({ ...r, athleteName: "a@b.co" })) });
    expect(JSON.stringify(w)).not.toMatch(EMAIL);
  });

  it("prints the coach's note only when the caller passes it", () => {
    const without = buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam", mode: "flight", current: landingAssessment(), review: { provenance: "coach_reviewed", requiresReview: false }, sourceNote: SRC });
    expect(without.reviewStatus.note).toBeNull();
    expect(pdfText(renderReportPdf(without, { theme: "dark" }).bytes)).not.toContain("Coach note");
    const withNote = buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam", mode: "flight", current: landingAssessment(), review: { provenance: "coach_reviewed", requiresReview: false, coachNote: "Softer knees." }, sourceNote: SRC });
    expect(withNote.reviewStatus.note).toBe("Softer knees.");
  });

  it("doesn't compare attempts scored with a different profile or version", () => {
    const prev = deepSquat();
    const other: StoredAssessment = { ...prev, score: { ...prev.score!, scoringProfileVersion: "1.0.0" } };
    const m = buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam", mode: "just-lift", current: shallowSquat(), previous: other, review: automated, sourceNote: SRC });
    const t = block<"table">(m, "previous")!;
    expect(t.rows).toEqual([]);
    expect(t.empty).toMatch(/different profile or version/);
  });

  it("says the result is unreviewed or awaiting review, and never claims a medical finding", () => {
    const m = buildAssessmentReport({ format: "coach_breakdown", generatedAt: G, athleteName: "Sam", mode: "just-lift", current: shallowSquat(), review: { provenance: "automated", requiresReview: true }, sourceNote: SRC });
    expect(m.reviewStatus.label).toMatch(/Awaiting coach review/i);
    expect(m.limitations.join(" ")).toMatch(/isn't a medical assessment/);
    expect(JSON.stringify(m)).not.toMatch(/\b(diagnos(is|ed)|injury risk is (low|high)|cleared)\b/i);
  });

  it("never counts an estimate as a personal record", () => {
    const m = buildAssessmentReport({ format: "trials_benchmark", generatedAt: G, athleteName: "Sam", mode: "athletic-trials", current: verticalPower(0.6, "2026-12-14T10:00:00Z", "v3"), earlier: [verticalPower(0.4, "2026-12-01T10:00:00Z", "v1")], review: automated, sourceNote: SRC });
    const recs = block<"table">(m, "records")!;
    const flight = recs.rows.find((r) => r.cells[0] === "Time in the air")!;
    expect(flight.cells[3]).toBe("Not counted");
  });

  it("builds the same PDF from the same input", () => {
    const a = renderReportPdf(onePageSquat(), { theme: "dark" }).bytes;
    const b = renderReportPdf(onePageSquat(), { theme: "dark" }).bytes;
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("names files by format and date only", () => {
    const m = onePageSquat();
    expect(reportFileName(m, "print")).toBe("vanta-athlete-one-page-2026-12-13-print.pdf");
    expect(reportFileName(m, "dark")).not.toMatch(/sam|rivers|rep-/i);
  });
});

describe("other formats", () => {
  it("coach breakdown runs to several pages with every check and the versions", () => {
    const m = buildAssessmentReport({ format: "coach_breakdown", generatedAt: G, athleteName: "Sam", mode: "just-lift", current: shallowSquat(), review: automated, sourceNote: SRC });
    const r = renderReportPdf(m, { theme: "print", frames: framesFor(m) });
    expect(r.pages).toBeGreaterThan(1);
    expect(checkPdfStructure(r.bytes).pages).toBe(r.pages);
    const text = pdfText(r.bytes);
    expect(text).toContain("EVERY CHECK");
    expect(text).toContain(`Page ${r.pages} of ${r.pages}`);
    expect(text).toMatch(/vanta\.scoring/);
  });

  it("before and after judges the correction with units", () => {
    const m = buildBeforeAfterReport({ generatedAt: G, athleteName: "Sam", mode: "vanta-trials", before: shallowSquat(), after: deepSquat(), review: automated, sourceNote: SRC });
    const focus = block<"facts">(m, "focus")!;
    expect(focus.facts.find((f) => f.label === "Before")!.value).toMatch(/°/);
    expect(focus.facts.find((f) => f.label === "Result")!.value).toMatch(/toward the target|now meets/);
  });

  it("weekly progress never mixes analysis methods", () => {
    const m = buildWeeklyProgressReport({ generatedAt: G, weekEnding: "2026-12-14", title: "Sam", team: false, reps: weeklyReps(), gradeBasis: "saved_automated" });
    const rows = block<"table">(m, "movements")!.rows;
    const squats = rows.filter((r) => r.cells[0] === "Squat");
    expect(squats).toHaveLength(2);
    const main = squats.find((r) => r.cells[1] === "5")!;
    expect(Number(main.cells[3])).toBeGreaterThan(60);
    expect(m.limitations.join(" ")).toMatch(/later change to a grade isn't reflected/);
    expect(renderReportPdf(m, { theme: "dark" }).pages).toBe(1);
  });

  it("team weekly groups by athlete", () => {
    const reps = [...weeklyReps(), ...weeklyReps().map((r) => ({ ...r, athleteId: "a2", athleteName: "Jo Park" }))];
    const m = buildWeeklyProgressReport({ generatedAt: G, weekEnding: "2026-12-14", title: "Varsity", team: true, reps });
    const labels = block<"table">(m, "movements")!.rows.map((r) => r.cells[0]);
    expect(labels.some((l) => l.startsWith("Jo Park:"))).toBe(true);
    expect(labels.some((l) => l.startsWith("Sam Rivers:"))).toBe(true);
  });

  it("Arena summary keeps React rounds from the game clock and the safety line", () => {
    const m = buildArenaSummaryReport({ generatedAt: G, athleteName: "Sam", gameName: "React", challengeName: "React: 5 rounds", optionLabel: null, createdAt: "2026-12-14T12:00:00Z", score: 82, displayScore: "236 ms", prStatus: "new_pr", previousBest: 78, measurementLabel: "Timed on this device", measurementClass: "local_device", scoringVersion: "arena-scoring-v1", rulesVersion: "react-rules-v1", comparableKey: "k", medianMs: 238, techniqueScore: null, reactRounds: REACT_ROUNDS, limitations: ["Tap timing includes screen and touch delay."], safetyCopy: "Keep the phone on a stable surface." });
    const rounds = block<"table">(m, "rounds")!;
    expect(rounds.rows).toHaveLength(5);
    expect(rounds.rows[2].cells[2]).toBe("False start");
    expect(m.limitations.join(" ")).toContain("stable surface");
    expect(blocks(m).some((b) => b.kind === "frames")).toBe(false);
    expect(renderReportPdf(m, { theme: "print" }).pages).toBe(1);
  });
});
