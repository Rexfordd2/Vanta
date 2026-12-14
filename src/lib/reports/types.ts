/**
 * Vanta V2 Phase 6: professional performance reports.
 *
 * A report is a plain data model built only from stored, versioned assessment records
 * (the saved pose samples re-measured by a named engine version, stored grades, stored
 * Arena attempts and stored coach reviews). Nothing is filled in: a block whose evidence
 * isn't available says so instead of showing a made-up value, chart or frame.
 *
 * The same model renders in the app and as a PDF (dark or print theme).
 */

export const REPORT_SCHEMA_VERSION = "vanta.report.v1.0" as const;

export type ReportFormat = "athlete_one_page" | "coach_breakdown" | "before_after" | "trials_benchmark" | "weekly_progress" | "arena_summary";

export const REPORT_FORMAT_LABELS: Record<ReportFormat, string> = {
  athlete_one_page: "Performance report",
  coach_breakdown: "Coach breakdown",
  before_after: "Before and after",
  trials_benchmark: "Athletic Trials benchmark",
  weekly_progress: "Weekly progress",
  arena_summary: "Arena attempt summary",
};

/** Same meanings as Vanta Vision's colours, plus neutral for plain facts. */
export type ReportTone = "within" | "attention" | "outside" | "unavailable" | "neutral";

export interface ReportHeader {
  formatLabel: string;
  /** The athlete's own display name, never an email address. */
  athleteName: string;
  /** ISO time of the assessment (or the period's end for weekly reports). */
  assessedAt: string | null;
  /** Shown instead of a single date (weekly reports). */
  periodText?: string;
  movement: string;
  /** Mode and the objective the athlete chose. */
  modeLabel: string;
  objective: string | null;
  status: { label: string; tone: ReportTone };
  /** The movement-specific score, or why there isn't one. */
  score: { value: number | null; outOf: number; text: string };
  confidence: { label: string; score: number | null; tone: ReportTone };
}

export interface ReportFact {
  label: string;
  value: string;
  tone?: ReportTone;
  detail?: string;
}

export interface ReportTableRow {
  cells: string[];
  tone?: ReportTone;
}

export interface ReportChartPoint {
  label: string;
  value: number | null;
  tone?: ReportTone;
}

export interface ReportChartSeries {
  label: string;
  points: ReportChartPoint[];
}

/** A moment in the video chosen for an annotated still. The image itself is captured on the device. */
export interface ReportFrameSlot {
  tMs: number;
  caption: string;
  tone: ReportTone;
  /** Why this moment was picked: the scoring check or ghost difference it shows. */
  source: "deviation" | "correction" | "ghost" | "event";
}

export interface ReportDrill {
  name: string;
  dose: string;
  purpose: string;
}

export type ReportBlock =
  | { kind: "facts"; id: string; title: string; facts: ReportFact[]; note?: string }
  | { kind: "table"; id: string; title: string; columns: string[]; rows: ReportTableRow[]; note?: string; empty?: string; moreRows?: number }
  | { kind: "chart"; id: string; title: string; unit: string; series: ReportChartSeries[]; threshold?: { value: number; label: string } | null; note?: string; empty?: string }
  | { kind: "frames"; id: string; title: string; frames: ReportFrameSlot[]; note?: string; empty?: string }
  | { kind: "list"; id: string; title: string; items: ReportFact[]; empty?: string; note?: string }
  | { kind: "drills"; id: string; title: string; drills: ReportDrill[]; reviewNote: string; empty?: string }
  | { kind: "text"; id: string; title: string; body: string; tone?: ReportTone };

export interface ReportSection {
  zone: "summary" | "evidence" | "coaching" | "detail";
  /** Two half-width blocks sit side by side; full blocks take the row. */
  blocks: Array<ReportBlock & { span?: "full" | "half" }>;
}

export interface ReportModel {
  schemaVersion: typeof REPORT_SCHEMA_VERSION;
  format: ReportFormat;
  /** Set by the caller so the same input gives the same report. */
  generatedAt: string;
  header: ReportHeader;
  sections: ReportSection[];
  /** Always shown in full; never hidden to fit a page. */
  limitations: string[];
  reviewStatus: { label: string; tone: ReportTone; note: string | null };
  /** Versions and sources the report was built from. */
  provenance: string[];
  /** One-page reports must fit a single page; the layout trims detail rows, never limitations. */
  onePage: boolean;
}

export interface ReportFrameImage {
  tMs: number;
  jpeg: { bytes: Uint8Array; width: number; height: number } | null;
  /** Set when the frame couldn't be captured, shown in its place. */
  failure?: string;
}

export type ReportTheme = "dark" | "print";
