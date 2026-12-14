// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const h = vi.hoisted(() => ({
  downloads: [] as Array<{ blob: Blob; name: string }>,
  arena: vi.fn(),
  name: vi.fn(),
}));

vi.mock("@/lib/vision/export", () => ({
  downloadExport: (blob: Blob, name: string) => h.downloads.push({ blob, name }),
}));
vi.mock("@/app/app/report-actions", () => ({
  getArenaReportDataAction: (...a: unknown[]) => h.arena(...a),
  getAthleteReportNameAction: (...a: unknown[]) => h.name(...a),
}));

import { ReportView } from "@/components/reports/report-view";
import { ArenaReportButton } from "@/components/reports/arena-report-button";
import { WeeklyReportButton } from "@/components/reports/weekly-report-button";
import { buildAssessmentReport } from "@/lib/reports";
import type { ArenaPackResultView } from "@/app/app/arena-pack-actions";
import { REACT_ROUNDS, shallowSquat, weeklyReps } from "./fixtures";

const RESULT = {
  attemptId: "att-1",
  gameSlug: "react",
  gameName: "React",
  challengeName: "React: 5 rounds",
  optionLabel: null,
  score: 82,
  displayScore: "236 ms",
  prStatus: "new_pr",
  previousBest: 78,
  measurementClass: "local_device",
  measurementLabel: "Timed on this device",
  primaryCue: "",
  safetyCopy: "Keep the phone on a stable surface.",
  limitations: ["Tap timing includes screen and touch delay."],
  shareText: "",
  rematchHref: "",
  captureHref: null,
  comparableKey: "k",
  matchId: null,
  roomId: null,
  eventId: null,
  medianMs: 238,
  techniqueScore: null,
  rematch: { gameSlug: "react", optionId: null, targetBpm: null },
  canChallenge: false,
} as unknown as ArenaPackResultView;

beforeEach(() => {
  h.downloads.length = 0;
  h.arena.mockReset();
  h.name.mockReset();
});
afterEach(cleanup);

describe("ReportView", () => {
  it("shows the report and downloads a PDF made on the device", async () => {
    const model = buildAssessmentReport({ format: "athlete_one_page", generatedAt: "2026-12-14T18:00:00.000Z", athleteName: "Sam Rivers", mode: "just-lift", current: shallowSquat(), review: { provenance: "automated", requiresReview: false }, sourceNote: "Recalculated on this device." });
    render(<ReportView model={model} />);
    expect(screen.getByText("Sam Rivers")).toBeInTheDocument();
    expect(screen.getByText("Measurement limitations")).toBeInTheDocument();
    expect(screen.getByText(/Automated; not reviewed by a coach/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Print-friendly" }));
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(h.downloads).toHaveLength(1);
    expect(h.downloads[0].name).toBe("vanta-athlete-one-page-2026-12-13-print.pdf");
    expect(h.downloads[0].blob.type).toBe("application/pdf");
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(h.downloads[0].blob.slice(0, 8));
    });
    expect(text).toBe("%PDF-1.4");
  });
});

describe("ArenaReportButton", () => {
  it("builds the summary from the saved attempt", async () => {
    h.arena.mockResolvedValue({ ok: true, data: { createdAt: "2026-12-14T12:00:00Z", scoringVersion: "arena-scoring-v1", rulesVersion: "react-rules-v1", reactRounds: REACT_ROUNDS } });
    h.name.mockResolvedValue({ ok: true, name: "Sam" });
    render(<ArenaReportButton result={RESULT} />);
    fireEvent.click(screen.getByRole("button", { name: /Attempt report/ }));
    await waitFor(() => expect(screen.getByTestId("report-view")).toBeInTheDocument());
    expect(h.arena).toHaveBeenCalledWith("att-1");
    expect(screen.getByText("False start")).toBeInTheDocument();
  });

  it("shows no report when the saved attempt can't be read", async () => {
    h.arena.mockResolvedValue({ ok: false, reason: "not_found" });
    h.name.mockResolvedValue({ ok: true, name: "Sam" });
    render(<ArenaReportButton result={RESULT} />);
    fireEvent.click(screen.getByRole("button", { name: /Attempt report/ }));
    await waitFor(() => expect(screen.getByText(/couldn.t be read/)).toBeInTheDocument());
    expect(screen.queryByTestId("report-view")).toBeNull();
  });
});

describe("WeeklyReportButton", () => {
  it("builds the weekly report only when asked", () => {
    render(<WeeklyReportButton title="Sam" team={false} gradeBasis="saved_automated" reps={weeklyReps()} />);
    expect(screen.queryByTestId("report-view")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Weekly progress report" }));
    expect(screen.getByTestId("report-view")).toHaveAttribute("data-format", "weekly_progress");
  });
});
