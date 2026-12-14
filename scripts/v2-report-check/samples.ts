import { buildArenaSummaryReport, buildAssessmentReport, buildBeforeAfterReport, buildWeeklyProgressReport, renderReportPdf, type ReportModel } from "@/lib/reports";
import { jpegSize } from "@/lib/reports/pdf/writer";
import { deepSquat, landingAssessment, REACT_ROUNDS, shallowSquat, TEST_JPEG, verticalPower, weeklyReps } from "@/tests/reports/fixtures";
// Renders every report format in both themes from synthetic fixtures (no real clips).
// Used by scripts/verify-report-pdfs.mjs.
const jpg = TEST_JPEG;
const sz = jpegSize(jpg)!;
const G = "2026-12-14T18:00:00.000Z";
const src = "Recalculated on this device from the pose samples saved with the video.";
const review = { provenance: "automated" as const, requiresReview: false };
const shallow = shallowSquat();
const models: Record<string, ReportModel> = {
  one_page_squat: buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam Rivers", mode: "just-lift", objective: "Technique", current: shallow, previous: { ...deepSquat(), capturedAt: "2026-12-06T17:00:00.000Z" }, review, sourceNote: src }),
  one_page_landing: buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam Rivers", mode: "flight", current: landingAssessment(), review: { provenance: "coach_reviewed", requiresReview: false, coachNote: "Softer knees on contact." }, sourceNote: src }),
  one_page_nodata: buildAssessmentReport({ format: "athlete_one_page", generatedAt: G, athleteName: "Sam Rivers", mode: "core", current: { repId: "x", capturedAt: null, movementLabel: "First step", record: null, score: null }, review, sourceNote: "No pose samples were saved with this video." }),
  coach: buildAssessmentReport({ format: "coach_breakdown", generatedAt: G, athleteName: "Sam Rivers", mode: "just-lift", current: shallow, previous: { ...deepSquat(), capturedAt: "2026-12-06T17:00:00.000Z" }, review: { provenance: "automated", requiresReview: true }, sourceNote: src }),
  trials: buildAssessmentReport({ format: "trials_benchmark", generatedAt: G, athleteName: "Sam Rivers", mode: "athletic-trials", current: verticalPower(0.52, "2026-12-14T10:00:00Z", "v3"), previous: verticalPower(0.49, "2026-12-10T10:00:00Z", "v2"), earlier: [verticalPower(0.49, "2026-12-10T10:00:00Z", "v2"), verticalPower(0.5, "2026-12-01T10:00:00Z", "v1")], review, sourceNote: src }),
  before_after: buildBeforeAfterReport({ generatedAt: G, athleteName: "Sam Rivers", mode: "vanta-trials", before: shallow, after: deepSquat(), review, sourceNote: src }),
  weekly: buildWeeklyProgressReport({ generatedAt: G, weekEnding: "2026-12-14", title: "Sam Rivers", team: false, reps: weeklyReps() }),
  arena: buildArenaSummaryReport({ generatedAt: G, athleteName: "Sam Rivers", gameName: "React", challengeName: "React: 5 rounds", optionLabel: null, createdAt: "2026-12-14T12:00:00Z", score: 82, displayScore: "236 ms", prStatus: "new_pr", previousBest: 78, measurementLabel: "Timed on this device", measurementClass: "local_device", scoringVersion: "arena-scoring-v1", rulesVersion: "react-rules-v1", comparableKey: "react|rounds:5|arena-scoring-v1", medianMs: 238, techniqueScore: null, reactRounds: REACT_ROUNDS, limitations: ["Tap timing includes screen and touch delay."], safetyCopy: "Keep the phone on a stable surface." }),
};
export function renderSamples() {
const files: { name: string; theme: string; bytes: Uint8Array; pages: number; overflowed: boolean; onePage: boolean }[] = [];
for (const [name, m] of Object.entries(models)) {
  const frames = m.sections.flatMap((s) => s.blocks).filter((b) => b.kind === "frames").flatMap((b) => (b as { frames: { tMs: number }[] }).frames).map((f, i) => ({ tMs: f.tMs, jpeg: i === 2 ? null : { bytes: jpg, ...sz }, failure: i === 2 ? "This frame couldn't be read from the video on this device." : undefined }));
  for (const theme of ["dark", "print"] as const) {
    const r = renderReportPdf(m, { theme, frames });
    files.push({ name, theme, bytes: r.bytes, pages: r.pages, overflowed: r.overflowed, onePage: m.format === "athlete_one_page" || m.format === "weekly_progress" || m.format === "arena_summary" });
  }
}
return files;
}
