// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { CorrectionLoopCard } from "@/components/progression/correction-loop-card";
import { scoreMeasurement } from "@/lib/scoring-v2/score";
import type { GhostCandidate, GhostSubject } from "@/lib/ghost";
import type { StoredAssessment } from "@/lib/reports/build";
import type { StoredVision } from "@/lib/vision/stored";
import { record } from "../scoring-v2/fixtures";

afterEach(cleanup);

const SQUAT = "just-lift.squat-tempo-control";
function vision(depth: number): StoredVision {
  const rec = record(SQUAT, {}, [{ thigh_angle_at_bottom_deg: { value: depth } }, { thigh_angle_at_bottom_deg: { value: depth } }]);
  rec.reps.forEach((r) => (r.metrics[0]!.evidenceTimestampsMs = [r.startMs + 400]));
  return { record: rec, score: scoreMeasurement(rec) } as unknown as StoredVision;
}
const subject: GhostSubject = { repId: "now", capturedAt: "2026-12-14T10:00:00.000Z", sessionId: "s", movementId: "squat", challengeId: "just-lift-squat-tempo", arenaGame: null, cameraAngle: "side", retryOfRepId: "before" };
const cand: GhostCandidate = { repId: "before", capturedAt: "2026-12-14T09:55:00.000Z", sessionId: "s", movementId: "squat", challengeId: "just-lift-squat-tempo", arenaGame: null, cameraAngle: "side", hasVideo: true, storedScore: 40, confidenceLevel: "high", requiresCoachReview: false, retryOfRepId: null };

function setup(nowDepth: number, beforeDepth: number | null, viewer: "athlete" | "coach" = "athlete") {
  const before = vision(beforeDepth ?? 0);
  const loadAttempt = vi.fn(async (): Promise<StoredAssessment | null> => (beforeDepth == null ? null : { repId: "before", capturedAt: cand.capturedAt, movementLabel: "Squat", record: before.record, score: before.score }));
  const onSeek = vi.fn();
  const onGhost = vi.fn();
  render(
    <CorrectionLoopCard
      repCaptureId="now"
      athlete={vision(nowDepth)}
      movementLabel="Squat"
      capturedAt={subject.capturedAt}
      mode="just-lift"
      viewer={viewer}
      fetchVision={vi.fn()}
      listCandidates={vi.fn(async () => ({ ok: true as const, list: { subject, candidates: [cand] } }))}
      loadAttempt={loadAttempt}
      onSeek={onSeek}
      onShowCorrectionGhost={onGhost}
    />
  );
  return { onSeek, onGhost, loadAttempt };
}

describe("CorrectionLoopCard", () => {
  it("shows the correction, its moments and drill, then validates the retry", async () => {
    const { onSeek, onGhost, loadAttempt } = setup(25, 40);
    expect(screen.getByTestId("correction-label")).toHaveTextContent("Squat depth reaches the target");
    const moments = screen.getAllByTestId("correction-moment");
    expect(moments.length).toBe(2);
    fireEvent.click(moments[0]!);
    expect(onSeek).toHaveBeenCalledWith(400);
    fireEvent.click(screen.getByRole("button", { name: "Show the correction ghost" }));
    expect(onGhost).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("correction-outcome")).toHaveAttribute("data-outcome", "improved"));
    expect(loadAttempt).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("correction-next-action")).toHaveAttribute("data-action", "retry");
    expect(screen.getByText(/never counted as improvement/)).toBeInTheDocument();
  });

  it("doesn't claim a change inside the uncertainty", async () => {
    setup(4, 6);
    await waitFor(() => expect(screen.getByTestId("correction-outcome")).toHaveAttribute("data-outcome", "within_uncertainty"));
  });

  it("says when the previous attempt can't be measured", async () => {
    setup(25, null);
    await waitFor(() => expect(screen.getByTestId("correction-compare")).toHaveTextContent("couldn't be measured"));
    expect(screen.getByTestId("correction-next-action")).toHaveAttribute("data-action", "retry");
  });

  it("lets a coach set the target and decision for the session only", async () => {
    setup(-10, -12, "coach");
    expect(screen.getByText(/For this session only/)).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("correction-override"), { target: { value: "progress" } });
    expect(screen.getByText("Coach decision: Progress.")).toBeInTheDocument();
    expect(screen.getByTestId("correction-next-action")).toHaveAttribute("data-action", "review");
  });
});
