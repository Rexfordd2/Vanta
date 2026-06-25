import { describe, expect, it } from "vitest";
import {
  buildUploadCaptureManifest,
  createCaptureSessionManifest,
  deriveResultDestination,
  finalizeManifestForSubmit,
  generateCaptureTag,
  mergeCaptureManifest,
  parseCaptureManifest,
  serializeCaptureManifest,
} from "@/lib/capture/capture-session-manifest";

describe("capture session manifest", () => {
  const sessionId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

  it("creates Grade live record manifest", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
    });
    expect(manifest.entryPoint).toBe("grade");
    expect(manifest.resultDestination).toBe("grade_result");
    expect(manifest.source).toBe("record");
    expect(manifest.captureTag).toMatch(/^VANTA-GRADE-/);
  });

  it("creates Grade upload manifest", () => {
    const file = new File(["x"], "clip.mp4", { type: "video/mp4" });
    const manifest = buildUploadCaptureManifest({
      source: "upload",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      file,
      captureSessionId: sessionId,
    });
    expect(manifest.source).toBe("upload");
    expect(manifest.mimeType).toBe("video/mp4");
    expect(manifest.fileExtension).toBe("mp4");
  });

  it("creates Game Mode live record manifest with attempt", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "landing-mechanics",
      cameraAngle: "side",
      captureSessionId: sessionId,
      exerciseType: "squat",
      captureMovementToken: "SQUATTEMPO",
      gameContext: {
        gameModeId: "just-lift",
        challengeId: "just-lift-squat-tempo-control",
        attemptId: "11111111-2222-3333-4444-555555555555",
      },
      targetBpm: 120,
      rhythmEnabled: true,
    });
    expect(manifest.entryPoint).toBe("game_mode");
    expect(manifest.resultDestination).toBe("game_result");
    expect(manifest.attemptId).toBe("11111111-2222-3333-4444-555555555555");
    expect(manifest.allowLowConfidenceResult).toBe(false);
    expect(manifest.captureTag).toContain("120BPM");
    expect(manifest.captureTag).toContain("SQUATTEMPO");
    expect(manifest.captureTag).not.toContain("LANDINGMECHA");
  });

  it("creates Game Mode upload manifest", () => {
    const file = new File(["x"], "lift.webm", { type: "video/webm" });
    const manifest = buildUploadCaptureManifest({
      source: "upload",
      movementId: "basic-jump-takeoff",
      cameraAngle: "front",
      file,
      captureSessionId: sessionId,
      gameContext: {
        gameModeId: "athletic-trials",
        challengeId: "athletic-trials-broad-jump",
        attemptId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      },
      targetBpm: 90,
    });
    expect(manifest.resultDestination).toBe("game_result");
    expect(manifest.captureTag).toMatch(/^VANTA-TRIALS-/);
  });

  it("preserves attemptId through finalize", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
      gameContext: {
        gameModeId: "just-lift",
        challengeId: "just-lift-squat-tempo-control",
        attemptId: "11111111-2222-3333-4444-555555555555",
      },
    });
    const finalized = finalizeManifestForSubmit(manifest, {
      repCaptureId: "rep-12345678-1234-1234-1234-123456789012",
      durationMs: 5000,
      metronomeStartTimestampMs: 1000,
    });
    expect(finalized.attemptId).toBe("11111111-2222-3333-4444-555555555555");
    expect(finalized.repCaptureId).toBe("rep-12345678-1234-1234-1234-123456789012");
    expect(finalized.captureQualityScore).toBeTypeOf("number");
  });

  it("serializes and parses manifest JSON", () => {
    const manifest = createCaptureSessionManifest({
      source: "upload",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
    });
    const serialized = serializeCaptureManifest(manifest);
    const parsed = parseCaptureManifest(JSON.parse(JSON.stringify(serialized)));
    expect(parsed?.captureSessionId).toBe(sessionId);
  });

  it("merges manifest updates and regenerates tag", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
    });
    const merged = mergeCaptureManifest(manifest, { targetBpm: 120 });
    expect(merged.targetBpm).toBe(120);
    expect(merged.captureTag).toContain("120BPM");
  });

  it("parses empty legacy manifest without crashing", () => {
    expect(parseCaptureManifest({})).toBeNull();
    expect(parseCaptureManifest(null)).toBeNull();
  });

  it("derives result destination from attemptId", () => {
    expect(deriveResultDestination(null)).toBe("grade_result");
    expect(deriveResultDestination("attempt-id")).toBe("game_result");
  });

  it("adds enhancement failure warnings on finalize", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
    });
    const finalized = finalizeManifestForSubmit(manifest, {
      durationMs: 3000,
      jointMapSnapshot: null,
      jointMapAvailable: false,
      readinessLimited: true,
    });
    expect(finalized.warnings).toContain("joint_map_unavailable");
    expect(finalized.warnings).toContain("readiness_limited");
  });
});

describe("capture tag generation", () => {
  it("matches spec examples shape", () => {
    const gradeTag = generateCaptureTag({
      captureSessionId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      entryPoint: "grade",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
    });
    expect(gradeTag).toMatch(/^VANTA-GRADE-BASICJUMPTAK-BASICJUMPTAK-SIDE-NA-a1b2$/);

    const jlTag = generateCaptureTag({
      captureSessionId: "e9f3aaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      entryPoint: "game_mode",
      gameModeId: "just-lift",
      challengeId: "just-lift-squat-tempo-control",
      movementId: "landing-mechanics",
      exerciseType: "squat",
      captureMovementToken: "SQUATTEMPO",
      cameraAngle: "side",
      targetBpm: 120,
    });
    expect(jlTag).toMatch(/^VANTA-JUSTLIFT-SQUATTEMPOCO-SQUATTEMPO-SIDE-120BPM-e9f3$/);
  });
});
