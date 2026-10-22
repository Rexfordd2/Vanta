import { describe, expect, it } from "vitest";
import {
  finishVantaOutboxAttempt,
  planVantaOutboxWrite,
  recoveryAuthorized,
  storeVantaOutboxRow,
} from "./athlete-houze-outbox";

const assessment = {
  sourceRecordId: "analysis-1",
  repCaptureId: "capture-1",
  sourceAthleteId: "11111111-1111-4111-8111-111111111111",
  occurredAt: "2026-10-22T18:00:00.000Z",
  movementId: "vertical_jump",
  totalScore: 70,
  confidenceScore: 80,
  analysisStatus: "scored",
  manualReviewRequired: false,
  environment: "production" as const,
};

describe("Vanta Houze delivery outbox", () => {
  it("does not queue an unlinked athlete", () => {
    expect(
      planVantaOutboxWrite({
        enrollment: "missing",
        assessment,
        delivery: { ok: false, skipped: true, reason: "not_linked" },
      }),
    ).toBeNull();
  });

  it("keeps a failed delivery retryable without storing camera media", () => {
    const row = planVantaOutboxWrite({
      enrollment: "linked",
      assessment,
      delivery: {
        ok: false,
        status: null,
        error: "network_error",
        permanent: false,
        attempts: 4,
      },
      now: new Date("2026-10-22T18:00:00.000Z"),
    });
    expect(row?.status).toBe("failed");
    expect(row?.event_id).toBe("vanta-assessment-analysis-1");
    expect(row?.schema_version).toBe("1.0.0");
    expect(JSON.stringify(row?.report)).not.toMatch(/video|camera|media/i);
    expect(row?.report).not.toHaveProperty("poseFrames");
  });

  it("holds a permanent refusal and accepts a later attachment", () => {
    const held = planVantaOutboxWrite({
      enrollment: "linked",
      assessment,
      delivery: { ok: false, status: 400, error: "permanent_400", permanent: true, attempts: 1 },
    });
    expect(held?.status).toBe("held");
    const finished = finishVantaOutboxAttempt({
      attemptCount: 2,
      delivery: {
        ok: true,
        status: 201,
        body: { status: "accepted", athleteId: "athlete-1" },
        attempts: 1,
      },
    });
    expect(finished.status).toBe("accepted");
  });

  it("does not replace an accepted row with a later failure", async () => {
    const saved: string[] = [];
    const ok = await storeVantaOutboxRow(
      {
        readStatus: async () => "accepted",
        save: async (row) => {
          saved.push(row.status);
          return true;
        },
      },
      planVantaOutboxWrite({
        enrollment: "linked",
        assessment,
        delivery: { ok: false, status: 503, error: "temporary_503", permanent: false, attempts: 1 },
      })!,
    );
    expect(ok).toBe(true);
    expect(saved).toEqual([]);
  });

  it("rejects a missing or mismatched recovery secret", () => {
    expect(recoveryAuthorized("Bearer secret", null)).toBe(false);
    expect(recoveryAuthorized("Bearer nope", "secret")).toBe(false);
    expect(recoveryAuthorized("Bearer secret", "secret")).toBe(true);
  });
});
