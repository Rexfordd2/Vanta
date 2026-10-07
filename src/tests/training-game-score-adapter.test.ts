import { describe, expect, it } from "vitest";
import {
  adaptRepCaptureSnapshotToTrainingGameScore,
  adaptRepResultToTrainingGameScore,
  type TrainingGameScoreCaptureSnapshot,
  type TrainingGameScoreRepResult,
} from "@/lib/scoring/training-game-score-adapter";

describe("training-game-score-adapter", () => {
  it("maps completed rep result to game score contract", () => {
    const repResult: TrainingGameScoreRepResult = {
      repId: "rep-1",
      sessionId: "session-1",
      movementId: "first-step-acceleration",
      capturedAt: "2026-06-01T10:00:00.000Z",
      analyzedAt: "2026-06-01T10:00:10.000Z",
      totalScore: 84,
      primaryFaultName: "Early hip rise",
      primaryCueText: "Drive the floor away",
      metricScores: [
        { label: "Form", score: 79 },
        { label: "Rhythm", score: 82 },
      ],
      detectedFaults: [{ name: "Early hip rise" }],
      recommendedCues: [{ athleteCue: "Drive the floor away" }],
      confidenceScore: 88,
      confidenceLevel: "high",
      confidenceKnown: true,
      requiresReview: false,
      videoGrading: {
        velocityScore: 86,
        repConsistencyScore: 80,
        tempoSyncScore: 76,
      },
    };

    const out = adaptRepResultToTrainingGameScore("athlete-1", repResult);
    expect(out.captureId).toBe("rep-1");
    expect(out.status).toBe("complete");
    expect(out.metrics.totalScore).toBe(84);
    expect(out.metrics.formScore).toBe(79);
    expect(out.metrics.velocityScore).toBe(86);
    expect(out.metrics.tempoScore).toBe(76);
    expect(out.feedback.summary).toContain("Drive the floor away");
    expect(out.feedback.corrections).toEqual(["Early hip rise"]);
    expect(out.confidence).toEqual({
      score: 88,
      level: "high",
      known: true,
      requiresReview: false,
      reasons: [],
    });
  });

  it("maps low-confidence rep to failed game score with guidance", () => {
    const lowConfidence: TrainingGameScoreRepResult = {
      repId: "rep-low",
      sessionId: "session-1",
      movementId: "back-squat",
      capturedAt: "2026-06-01T10:00:00.000Z",
      analyzedAt: "2026-06-01T10:00:10.000Z",
      totalScore: 0,
      primaryFaultName: null,
      primaryCueText: null,
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      confidenceScore: 12,
      confidenceLevel: "low",
      confidenceKnown: true,
      confidenceReasons: ["Insufficient pose visibility"],
      requiresReview: true,
      videoGrading: {
        sufficient: false,
        velocityScore: null,
        repConsistencyScore: null,
        tempoSyncScore: null,
        insufficientReasons: ["Too few pose frames"],
      },
    };

    const out = adaptRepResultToTrainingGameScore("athlete-1", lowConfidence);
    expect(out.status).toBe("failed");
    expect(out.metrics.totalScore).toBe(0);
    expect(out.feedback.summary).toMatch(/Confidence: 12\/100/i);
    expect(out.feedback.suggestedExercises.length).toBeGreaterThan(0);
    expect(out.confidence?.known).toBe(true);
    expect(out.confidence?.level).toBe("low");
    expect(out.confidence?.requiresReview).toBe(true);
  });

  it("maps queued/processing snapshots into game score lifecycle states", () => {
    const queuedCapture: TrainingGameScoreCaptureSnapshot = {
      id: "rep-queued",
      sessionId: "session-1",
      movementId: "first-step-acceleration",
      analysisStatus: "queued",
      durationMs: null,
      capturedAt: "2026-06-01T10:00:00.000Z",
      uploadError: null,
    };
    const processingCapture: TrainingGameScoreCaptureSnapshot = {
      ...queuedCapture,
      id: "rep-processing",
      analysisStatus: "processing",
    };
    const failedCapture: TrainingGameScoreCaptureSnapshot = {
      ...queuedCapture,
      id: "rep-failed",
      analysisStatus: "failed",
      uploadError: "Upload timed out.",
    };

    expect(
      adaptRepCaptureSnapshotToTrainingGameScore("athlete-1", queuedCapture).status
    ).toBe("capturing");
    expect(
      adaptRepCaptureSnapshotToTrainingGameScore("athlete-1", processingCapture).status
    ).toBe("processing");

    const failed = adaptRepCaptureSnapshotToTrainingGameScore("athlete-1", failedCapture);
    expect(failed.status).toBe("failed");
    expect(failed.feedback.summary).toBe("Upload timed out.");
  });

  it("maps unknown-confidence rep to failed game score", () => {
    const unknownConfidence: TrainingGameScoreRepResult = {
      repId: "rep-unknown",
      sessionId: "session-1",
      movementId: "back-squat",
      capturedAt: "2026-06-01T10:00:00.000Z",
      analyzedAt: "2026-06-01T10:00:10.000Z",
      totalScore: 72,
      primaryFaultName: null,
      primaryCueText: null,
      metricScores: [{ label: "Form", score: 72 }],
      detectedFaults: [],
      recommendedCues: [],
      confidenceKnown: false,
      confidenceScore: 72,
      confidenceLevel: "medium",
      requiresReview: false,
      videoGrading: {
        sufficient: true,
        velocityScore: 70,
        repConsistencyScore: 70,
        tempoSyncScore: 70,
      },
    };

    const out = adaptRepResultToTrainingGameScore("athlete-1", unknownConfidence);
    expect(out.status).toBe("failed");
    expect(out.metrics.totalScore).toBe(0);
  });
});
