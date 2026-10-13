/**
 * B-02 Upload Flow Tests
 *
 * Covers the three-phase upload sequence introduced in B-02:
 *   Phase 1: createRepCaptureAction — inserts rep_captures row in "queued" status
 *   Phase 2: uploadRepVideo / uploadRepVideoWithProgress — transfers bytes to Storage
 *   Phase 3: analyzeRepAction — stamps storage coordinates, runs analysis
 *
 * Test groups:
 *   1. uploadRepVideo — success path (Supabase SDK wrapper)
 *   2. uploadRepVideo — failure path (storage error propagated as thrown error)
 *   3. uploadRepThumbnail — success and failure
 *   4. createRepCaptureAction — rep creation (field contract + queued status)
 *   5. analyzeRepAction — stamps video_path/storage_bucket then runs analysis
 *   6. analyzeRepAction — invalid movement ID rejected before DB call
 *   7. Processing handoff — analyzeRepAction stamps "processing" before analysis
 *   8. Session creation — startSessionAction stores movement + source fields
 */

import { describe, expect, it, vi, beforeEach } from "vitest";

const { mockedRunVideoPipeline } = vi.hoisted(() => ({
  mockedRunVideoPipeline: vi.fn().mockResolvedValue(undefined),
}));

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("@/modules/rep-processing/rep-video-pipeline", () => ({
  runRepVideoPipelineWithClient: mockedRunVideoPipeline,
  scheduleRepVideoPipeline: vi.fn(),
  runRepVideoPipelineJob: vi.fn(),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(),
}));

vi.mock("@/modules/analysis-adapters/analysis-orchestrator", () => ({
  orchestrateAnalysis: vi.fn(),
}));

vi.mock("@/modules/scoring-models", () => ({
  getScoringModel: vi.fn().mockReturnValue({
    id: "first-step-acceleration-v1",
    trialPassThreshold: 70,
  }),
}));

vi.mock("@/modules/missions", () => ({
  assignMissionFromRep: vi.fn().mockReturnValue({
    type: "threshold",
    title: "Hit 80",
    description: "Push to 80 on your next rep.",
    targetScore: 80,
    expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
  }),
  evaluateTrialCompletion: vi.fn().mockReturnValue({
    completed: false,
    updatedMission: { status: "in-progress" },
  }),
}));

vi.mock("@/modules/achievements", () => ({
  ACHIEVEMENTS: [],
}));

vi.mock("@/lib/supabase/repositories/sessions", () => ({
  writeRepAnalysis: vi.fn().mockResolvedValue({
    analysis: { id: "analysis-uuid-b02" },
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
  }),
  listAthleteSessions: vi.fn().mockResolvedValue([]),
  upsertSessionScore: vi.fn().mockResolvedValue({}),
  getActiveSession: vi.fn().mockResolvedValue(null),
  getOrCreateActiveSession: vi.fn(),
  createSession: vi.fn(),
  updateSession: vi.fn(),
  createRepCapture: vi.fn(),
  updateRepCapture: vi.fn(),
  insertPoseFrames: vi.fn().mockResolvedValue([]),
  replacePoseFramesForRep: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/supabase/repositories/missions", () => ({
  listAthleteMissions: vi.fn().mockResolvedValue([]),
  createMission: vi.fn().mockResolvedValue({}),
  updateMission: vi.fn().mockResolvedValue({}),
  createAchievement: vi.fn().mockResolvedValue({}),
  listAthleteAchievements: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/supabase/repositories/analysis-mapper", () => ({
  mapScoringResultToWritePayload: vi.fn().mockReturnValue({
    analysis: { status: "completed", rep_band: "solid" },
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
  }),
}));

// ─── Imports ──────────────────────────────────────────────────────────────────

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import {
  createRepCapture,
  updateRepCapture,
  createSession,
} from "@/lib/supabase/repositories/sessions";
import {
  createMission,
  listAthleteMissions,
} from "@/lib/supabase/repositories/missions";
import {
  uploadRepVideo,
  uploadRepThumbnail,
  buildRepVideoPath,
  buildRepThumbnailPath,
} from "@/lib/supabase/storage";
import {
  createRepCaptureAction,
  analyzeRepAction,
  startSessionAction,
  stampRepVideoUploadAction,
} from "@/app/app/actions";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const ATHLETE_ID = "athlete-upload-001";
const SESSION_ID = "session-upload-001";
const REP_CAPTURE_ID = "rep-upload-001";

const mockedCreateClient = vi.mocked(createSupabaseServerComponentClient);
const mockedOrchestrate = vi.mocked(orchestrateAnalysis);
const mockedCreateRepCapture = vi.mocked(createRepCapture);
const mockedUpdateRepCapture = vi.mocked(updateRepCapture);
const mockedCreateSession = vi.mocked(createSession);
const mockedCreateMission = vi.mocked(createMission);
const mockedListAthleteMissions = vi.mocked(listAthleteMissions);

function makeRepCaptureRow(overrides: Record<string, unknown> = {}) {
  return {
    id: REP_CAPTURE_ID,
    session_id: SESSION_ID,
    athlete_id: ATHLETE_ID,
    movement_id: "first-step-acceleration",
    camera_angle: "side",
    analysis_status: "queued",
    rep_band: null,
    primary_score: null,
    storage_bucket: null,
    video_path: null,
    thumbnail_bucket: null,
    thumbnail_path: null,
    duration_ms: null,
    captured_at: new Date().toISOString(),
    upload_metadata: { source: "upload", cameraAngle: "side" },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeAuthClient(
  userId = ATHLETE_ID,
  repCaptureInsertResult: Record<string, unknown> | null = null,
  role: "athlete" | "coach" | "admin" | null = "athlete"
) {
  const updateSpy = vi.fn();
  const insertSpy = vi.fn();
  let lastInsertResult: unknown = null;
  let fromTable: string | null = null;

  function makeChain(): object {
    const self = new Proxy({} as Record<string, unknown>, {
      get(_t, prop: string) {
        if (prop === "then") {
          return (res: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: lastInsertResult, error: null }).then(res);
        }
        if (prop === "maybeSingle" || prop === "single") {
          return () => {
            if (fromTable === "rep_captures") {
              return Promise.resolve({
                data:
                  lastInsertResult ??
                  repCaptureInsertResult ?? {
                    id: REP_CAPTURE_ID,
                    analysis_status: "queued",
                    athlete_id: userId,
                    movement_id: "first-step-acceleration",
                    session_id: SESSION_ID,
                  },
                error: null,
              });
            }
            if (fromTable === "rep_analyses" || fromTable === "coach_reviews") {
              return Promise.resolve({ data: null, error: null });
            }
            return Promise.resolve({ data: lastInsertResult, error: null });
          };
        }
        if (prop === "update") {
          return (payload: unknown) => {
            updateSpy(payload);
            return self;
          };
        }
        if (prop === "insert") {
          return (payload: unknown) => {
            insertSpy(payload);
            if (fromTable === "rep_captures" && repCaptureInsertResult) {
              lastInsertResult = repCaptureInsertResult;
            } else {
              lastInsertResult = null;
            }
            return self;
          };
        }
        // All other chainable methods: select, eq, neq, in, order, limit, etc.
        return () => self;
      },
    });
    return self;
  }

  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: userId, app_metadata: { role }, user_metadata: { role } } },
        error: null,
      }),
    },
    from: vi.fn().mockImplementation((table: string) => {
      fromTable = table;
      return makeChain();
    }),
    updateSpy,
    insertSpy,
  };

  return client;
}

/** Supabase mock that satisfies `buildSubmitRepResultFromDb` after a mocked video pipeline. */
function makeAuthClientForVideoAnalyzeResult(
  userId = ATHLETE_ID,
  primaryScore = 81,
  analysisId = "analysis-uuid-b02"
) {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: userId, app_metadata: { role: "athlete" }, user_metadata: { role: "athlete" } } },
        error: null,
      }),
    },
    from: vi.fn().mockImplementation((table: string) => {
      const row =
        table === "rep_analyses"
          ? {
              id: analysisId,
              confidence_summary: { level: "high" as const, requiresReview: false },
            }
          : table === "rep_captures"
            ? { primary_score: primaryScore }
            : null;

      const chain: Record<string, unknown> = {};
      const self = new Proxy(chain, {
        get(_t, prop: string) {
          if (prop === "then") {
            return (resolve: (v: { data: unknown; error: null }) => void) =>
              Promise.resolve({ data: row, error: null }).then(resolve);
          }
          if (prop === "maybeSingle" || prop === "single") {
            return () => Promise.resolve({ data: row, error: null });
          }
          if (prop === "update") {
            return () => self;
          }
          return () => self;
        },
      });
      return self;
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedRunVideoPipeline.mockResolvedValue(undefined);
});

// ─── 1. uploadRepVideo — success ──────────────────────────────────────────────

describe("uploadRepVideo — success", () => {
  it("calls supabase.storage.from(bucket).upload with the correct path and body", async () => {
    const uploadSpy = vi.fn().mockResolvedValue({
      data: { path: "athlete-1/session-1/rep-1/clip.mp4", id: "obj-1" },
      error: null,
    });
    const storageMock = {
      from: vi.fn().mockReturnValue({ upload: uploadSpy }),
    };
    const client = { storage: storageMock } as unknown as SupabaseTypedClient;

    const result = await uploadRepVideo(client, {
      athleteId: "athlete-1",
      sessionId: "session-1",
      repId: "rep-1",
      filename: "clip.mp4",
      body: new Uint8Array([1, 2, 3]),
      contentType: "video/mp4",
    });

    expect(storageMock.from).toHaveBeenCalledWith("rep-videos");
    expect(uploadSpy).toHaveBeenCalledWith(
      "athlete-1/session-1/rep-1/clip.mp4",
      expect.any(Uint8Array),
      expect.objectContaining({ contentType: "video/mp4" })
    );
    expect(result.bucket).toBe("rep-videos");
    expect(result.path).toBe("athlete-1/session-1/rep-1/clip.mp4");
  });

  it("upsert: true is respected when passed", async () => {
    const uploadSpy = vi.fn().mockResolvedValue({
      data: { path: "a/s/r/clip.mp4", id: "obj-2" },
      error: null,
    });
    const client = {
      storage: { from: vi.fn().mockReturnValue({ upload: uploadSpy }) },
    } as unknown as SupabaseTypedClient;

    await uploadRepVideo(client, {
      athleteId: "a",
      sessionId: "s",
      repId: "r",
      filename: "clip.mp4",
      body: new Uint8Array([]),
      contentType: "video/mp4",
      upsert: true,
    });

    expect(uploadSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.anything(),
      expect.objectContaining({ upsert: true })
    );
  });

  it("returns the correct bucket name from env default", async () => {
    const uploadSpy = vi.fn().mockResolvedValue({
      data: { path: "a/s/r/v.mp4", id: "x" },
      error: null,
    });
    const client = {
      storage: { from: vi.fn().mockReturnValue({ upload: uploadSpy }) },
    } as unknown as SupabaseTypedClient;

    const result = await uploadRepVideo(client, {
      athleteId: "a",
      sessionId: "s",
      repId: "r",
      filename: "v.mp4",
      body: new Uint8Array([]),
      contentType: "video/mp4",
    });

    expect(result.bucket).toBe("rep-videos");
  });
});

// ─── 2. uploadRepVideo — failure ──────────────────────────────────────────────

describe("uploadRepVideo — failure", () => {
  it("throws when storage returns an error object", async () => {
    const storageError = { message: "Bucket not found", statusCode: "404" };
    const uploadSpy = vi.fn().mockResolvedValue({ data: null, error: storageError });
    const client = {
      storage: { from: vi.fn().mockReturnValue({ upload: uploadSpy }) },
    } as unknown as SupabaseTypedClient;

    await expect(
      uploadRepVideo(client, {
        athleteId: "a",
        sessionId: "s",
        repId: "r",
        filename: "clip.mp4",
        body: new Uint8Array([]),
        contentType: "video/mp4",
      })
    ).rejects.toMatchObject({ message: "Bucket not found" });
  });

  it("throws when storage returns a 403 policy violation", async () => {
    const storageError = { message: "new row violates row-level security policy", statusCode: "403" };
    const uploadSpy = vi.fn().mockResolvedValue({ data: null, error: storageError });
    const client = {
      storage: { from: vi.fn().mockReturnValue({ upload: uploadSpy }) },
    } as unknown as SupabaseTypedClient;

    await expect(
      uploadRepVideo(client, {
        athleteId: "a",
        sessionId: "s",
        repId: "r",
        filename: "clip.mp4",
        body: new Uint8Array([]),
        contentType: "video/mp4",
      })
    ).rejects.toMatchObject({ message: expect.stringContaining("row-level security") });
  });

  it("does not swallow the error — rejection propagates to caller", async () => {
    const uploadSpy = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "network timeout" },
    });
    const client = {
      storage: { from: vi.fn().mockReturnValue({ upload: uploadSpy }) },
    } as unknown as SupabaseTypedClient;

    let caught: unknown = null;
    try {
      await uploadRepVideo(client, {
        athleteId: "a",
        sessionId: "s",
        repId: "r",
        filename: "clip.mp4",
        body: new Uint8Array([]),
        contentType: "video/mp4",
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).not.toBeNull();
  });
});

// ─── 3. uploadRepThumbnail — success and failure ──────────────────────────────

describe("uploadRepThumbnail — success and failure", () => {
  it("uses the rep-thumbnails bucket and appends 'thumbnail' subfolder to path", async () => {
    const uploadSpy = vi.fn().mockResolvedValue({
      data: { path: "a/s/r/thumbnail/frame.jpg", id: "thumb-1" },
      error: null,
    });
    const fromSpy = vi.fn().mockReturnValue({ upload: uploadSpy });
    const client = { storage: { from: fromSpy } } as unknown as SupabaseTypedClient;

    const result = await uploadRepThumbnail(client, {
      athleteId: "a",
      sessionId: "s",
      repId: "r",
      filename: "frame.jpg",
      body: new Uint8Array([0xff, 0xd8]),
      contentType: "image/jpeg",
    });

    expect(fromSpy).toHaveBeenCalledWith("rep-thumbnails");
    expect(result.path).toBe("a/s/r/thumbnail/frame.jpg");
    expect(result.bucket).toBe("rep-thumbnails");
  });

  it("throws on thumbnail upload error", async () => {
    const uploadSpy = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "File size limit exceeded" },
    });
    const client = {
      storage: { from: vi.fn().mockReturnValue({ upload: uploadSpy }) },
    } as unknown as SupabaseTypedClient;

    await expect(
      uploadRepThumbnail(client, {
        athleteId: "a",
        sessionId: "s",
        repId: "r",
        filename: "frame.jpg",
        body: new Uint8Array([]),
        contentType: "image/jpeg",
      })
    ).rejects.toMatchObject({ message: "File size limit exceeded" });
  });
});

// ─── 4. createRepCaptureAction — rep creation ─────────────────────────────────

describe("createRepCaptureAction — rep creation", () => {
  it("creates a rep_captures row with analysis_status 'queued'", async () => {
    const captureRow = makeRepCaptureRow({ analysis_status: "queued" });
    const authClient = makeAuthClient(
      ATHLETE_ID,
      captureRow as unknown as Record<string, unknown>
    );
    mockedCreateClient.mockResolvedValue(authClient as never);

    const result = await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unexpected");
    expect(result.data.repCaptureId).toBe(REP_CAPTURE_ID);
    expect(result.data.athleteId).toBe(ATHLETE_ID);
    expect(result.data.sessionId).toBe(SESSION_ID);

    expect(authClient.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: SESSION_ID,
        analysis_status: "queued",
        movement_id: "first-step-acceleration",
      })
    );
  });

  it("rejects an unknown movement ID before touching the DB", async () => {
    mockedCreateClient.mockResolvedValue(makeAuthClient() as never);

    const bad = await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "broad-jump" as never,
      source: "upload",
      cameraAngle: "side",
    });
    expect(bad.success).toBe(false);
    if (bad.success) throw new Error("unexpected");
    expect(bad.error.code).toBe("VALIDATION_ERROR");

    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it("stores upload_metadata.source in the insert payload", async () => {
    const captureRow = makeRepCaptureRow({
      upload_metadata: { source: "upload", cameraAngle: "front" },
    });
    const authClient = makeAuthClient(
      ATHLETE_ID,
      captureRow as unknown as Record<string, unknown>
    );
    mockedCreateClient.mockResolvedValue(authClient as never);

    await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "sprint-mechanics",
      source: "upload",
      cameraAngle: "front",
    });

    expect(authClient.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        upload_metadata: expect.objectContaining({ source: "upload" }),
      })
    );
  });

  it("stores fileIntent in upload_metadata when provided", async () => {
    const captureRow = makeRepCaptureRow();
    const authClient = makeAuthClient(
      ATHLETE_ID,
      captureRow as unknown as Record<string, unknown>
    );
    mockedCreateClient.mockResolvedValue(authClient as never);

    await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      fileIntent: {
        originalFilename: "workout.mp4",
        fileSizeBytes: 4096,
        mimeType: "video/mp4",
      },
    });

    expect(authClient.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        upload_metadata: expect.objectContaining({
          originalFilename: "workout.mp4",
          fileSizeBytes: 4096,
          mimeType: "video/mp4",
          uploadIntentAt: expect.any(String),
        }),
      })
    );
  });

  it("stores retryOfRepId in upload_metadata when provided", async () => {
    const captureRow = makeRepCaptureRow();
    const authClient = makeAuthClient(
      ATHLETE_ID,
      captureRow as unknown as Record<string, unknown>
    );
    mockedCreateClient.mockResolvedValue(authClient as never);

    await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      retryOfRepId: "original-rep-id",
    });

    expect(authClient.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        upload_metadata: expect.objectContaining({ retryOfRepId: "original-rep-id" }),
      })
    );
  });

  it("persists capture manifest fields from captureManifestJson", async () => {
    const captureRow = makeRepCaptureRow({
      capture_manifest: {},
      capture_tag: null,
    });
    const authClient = makeAuthClient(
      ATHLETE_ID,
      captureRow as unknown as Record<string, unknown>
    );
    mockedCreateClient.mockResolvedValue(authClient as never);

    const manifestJson = JSON.stringify({
      captureSessionId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      createdAt: "2026-06-24T00:00:00.000Z",
      source: "upload",
      entryPoint: "grade",
      resultDestination: "grade_result",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      deviceType: "desktop",
      browser: "chrome",
      orientation: "portrait",
      warnings: [],
      rhythmEnabled: false,
      requiredSignals: ["pose", "form"],
      minimumConfidenceThreshold: 35,
      allowLowConfidenceResult: true,
      lowConfidenceFallbackMode: "hide_scores",
      captureTag: "VANTA-GRADE-FIRSTSTEPACC-FIRSTSTEPACC-SIDE-NA-a1b2",
      captureQualityScore: 72,
    });

    await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      captureManifestJson: manifestJson,
    });

    expect(authClient.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        capture_tag: "VANTA-GRADE-FIRSTSTEPACC-FIRSTSTEPACC-SIDE-NA-a1b2",
        capture_quality_score: 72,
        capture_manifest: expect.objectContaining({
          entryPoint: "grade",
          source: "upload",
          movementId: "first-step-acceleration",
        }),
      })
    );
  });

  it("persists capture manifest from fileIntent.captureManifestJson fallback", async () => {
    const captureRow = makeRepCaptureRow({
      capture_manifest: {},
      capture_tag: null,
    });
    const authClient = makeAuthClient(
      ATHLETE_ID,
      captureRow as unknown as Record<string, unknown>
    );
    mockedCreateClient.mockResolvedValue(authClient as never);

    const manifestJson = JSON.stringify({
      captureSessionId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      createdAt: "2026-06-24T00:00:00.000Z",
      source: "upload",
      entryPoint: "grade",
      resultDestination: "grade_result",
      movementId: "first-step-acceleration",
      cameraAngle: "side",
      warnings: [],
      rhythmEnabled: false,
      requiredSignals: ["pose", "form"],
      minimumConfidenceThreshold: 35,
      allowLowConfidenceResult: true,
      lowConfidenceFallbackMode: "hide_scores",
      captureTag: "VANTA-GRADE-FIRSTSTEPACC-FIRSTSTEPACC-SIDE-NA-a1b2",
      captureQualityScore: 55,
    });

    await createRepCaptureAction({
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      fileIntent: {
        originalFilename: "clip.mp4",
        fileSizeBytes: 28,
        mimeType: "video/mp4",
        captureManifestJson: manifestJson,
      },
    });

    expect(authClient.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        capture_tag: "VANTA-GRADE-FIRSTSTEPACC-FIRSTSTEPACC-SIDE-NA-a1b2",
        capture_quality_score: 55,
        capture_manifest: expect.objectContaining({
          entryPoint: "grade",
          source: "upload",
        }),
      })
    );
  });
});

describe("stampRepVideoUploadAction", () => {
  it("writes video_path, storage_bucket, merged metadata, clears upload_error", async () => {
    const row = makeRepCaptureRow({
      analysis_status: "queued",
      upload_metadata: { source: "upload", cameraAngle: "side" },
    });
    const updatePayloads: unknown[] = [];

    mockedCreateClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: ATHLETE_ID, app_metadata: { role: "athlete" }, user_metadata: { role: "athlete" } } },
          error: null,
        }),
      },
      from: vi.fn().mockImplementation((table: string) => {
        expect(table).toBe("rep_captures");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
              }),
            }),
          }),
          update: vi.fn().mockImplementation((payload: unknown) => {
            updatePayloads.push(payload);
            return {
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({ error: null }),
              }),
            };
          }),
        };
      }),
    } as never);

    const stamped = await stampRepVideoUploadAction({
      repCaptureId: REP_CAPTURE_ID,
      storageBucket: "rep-videos",
      videoPath: "a/b/c/clip.mp4",
      file: {
        originalFilename: "clip.mp4",
        fileSizeBytes: 1024,
        mimeType: "video/mp4",
      },
    });

    expect(stamped.success).toBe(true);
    expect(updatePayloads).toHaveLength(1);
    expect(updatePayloads[0]).toMatchObject({
      video_path: "a/b/c/clip.mp4",
      storage_bucket: "rep-videos",
      upload_error: null,
      analysis_status: "uploaded",
    });
    expect(
      (updatePayloads[0] as { upload_metadata: Record<string, unknown> }).upload_metadata
    ).toMatchObject({
      source: "upload",
      originalFilename: "clip.mp4",
      fileSizeBytes: 1024,
      mimeType: "video/mp4",
      videoStoredAt: expect.any(String),
    });
  });

  it("sets analysis_status to uploaded when rep was failed (retry path)", async () => {
    const row = makeRepCaptureRow({
      analysis_status: "failed",
      upload_metadata: {},
    });
    const updatePayloads: unknown[] = [];

    mockedCreateClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: ATHLETE_ID, app_metadata: { role: "athlete" }, user_metadata: { role: "athlete" } } },
          error: null,
        }),
      },
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
            }),
          }),
        }),
        update: vi.fn().mockImplementation((payload: unknown) => {
          updatePayloads.push(payload);
          return {
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ error: null }),
            }),
          };
        }),
      })),
    } as never);

    const stamped = await stampRepVideoUploadAction({
      repCaptureId: REP_CAPTURE_ID,
      storageBucket: "rep-videos",
      videoPath: "a/b/c/x.mp4",
      file: {
        originalFilename: "x.mp4",
        fileSizeBytes: 512,
        mimeType: "video/mp4",
      },
    });

    expect(stamped.success).toBe(true);
    expect(updatePayloads[0]).toMatchObject({ analysis_status: "uploaded" });
  });
});

// ─── 5. analyzeRepAction — stamps storage coordinates ─────────────────────────

describe("analyzeRepAction — storage coordinate stamping", () => {
  it("updates rep_captures with video_path and storage_bucket before running the video pipeline", async () => {
    mockedUpdateRepCapture.mockResolvedValue(undefined as never);
    mockedCreateClient.mockResolvedValue(makeAuthClientForVideoAnalyzeResult() as never);
    mockedOrchestrate.mockReturnValue({
      repId: REP_CAPTURE_ID,
      movementId: "first-step-acceleration",
      totalScore: 81,
      qualityScore: 79,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 85,
      confidenceRating: { score: 85, level: "high", requiresReview: false, reasons: [] },
      band: "elite",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "next_session",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      videoPath: "athlete-upload-001/session-upload-001/rep-upload-001/clip.mp4",
      storageBucket: "rep-videos",
    });

    expect(mockedUpdateRepCapture).toHaveBeenCalledWith(
      expect.anything(),
      REP_CAPTURE_ID,
      expect.objectContaining({
        video_path: "athlete-upload-001/session-upload-001/rep-upload-001/clip.mp4",
        storage_bucket: "rep-videos",
      })
    );
    expect(mockedUpdateRepCapture).not.toHaveBeenCalledWith(
      expect.anything(),
      REP_CAPTURE_ID,
      expect.objectContaining({ analysis_status: "processing" })
    );
    expect(mockedRunVideoPipeline).toHaveBeenCalledWith(
      expect.anything(),
      REP_CAPTURE_ID,
      expect.objectContaining({ expectedAthleteId: ATHLETE_ID })
    );
  });

  it("runs without error when no videoPath is supplied (no-video analysis path)", async () => {
    mockedUpdateRepCapture.mockResolvedValue(undefined as never);
    mockedCreateClient.mockResolvedValue(makeAuthClient() as never);
    mockedOrchestrate.mockReturnValue({
      repId: REP_CAPTURE_ID,
      movementId: "sprint-mechanics",
      totalScore: 70,
      qualityScore: 68,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 60,
      confidenceRating: { score: 60, level: "medium", requiresReview: false, reasons: [] },
      band: "developing",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "retry",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    const result = await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "sprint-mechanics",
      source: "upload",
      cameraAngle: "side",
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unexpected");
    expect(result.data.repCaptureId).toBe(REP_CAPTURE_ID);
    expect(result.data.totalScore).toBe(70);
  });
});

describe("analyzeRepAction — client pose frames", () => {
  function makeDummyFrames(count: number): LandmarkFrame[] {
    return Array.from({ length: count }, (_, i) => ({
      frameIndex: i,
      timestampMs: i * 33,
      landmarks: { nose: { x: 0.5, y: 0.5, visibility: 0.99 } },
    }));
  }

  const scoringResultTail = {
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 85,
    confidenceRating: { score: 85, level: "high" as const, requiresReview: false, reasons: [] },
    band: "elite" as const,
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
    primaryFault: null,
    primaryCue: null,
    nextAction: "next_session" as const,
    provider: "production" as const,
    adapterId: "production-v1",
    analyzedAt: new Date().toISOString(),
    notes: [],
    publishedToAthlete: true,
  };

  it("forwards client pose frames to the video pipeline when storage coordinates exist", async () => {
    mockedUpdateRepCapture.mockResolvedValue(undefined as never);
    mockedCreateClient.mockResolvedValue(makeAuthClientForVideoAnalyzeResult() as never);

    const frames = makeDummyFrames(MIN_FRAMES_REQUIRED);

    await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      videoPath: "a/b/c/clip.mp4",
      storageBucket: "rep-videos",
      poseFrames: frames,
    });

    expect(mockedRunVideoPipeline).toHaveBeenCalledWith(
      expect.anything(),
      REP_CAPTURE_ID,
      expect.objectContaining({ poseFramesOverride: frames })
    );
  });

  it("omits rawPayload when poseFrames are below the minimum threshold", async () => {
    mockedUpdateRepCapture.mockResolvedValue(undefined as never);
    mockedCreateClient.mockResolvedValue(makeAuthClient() as never);
    mockedOrchestrate.mockReturnValue({
      repId: REP_CAPTURE_ID,
      movementId: "first-step-acceleration",
      totalScore: 71,
      qualityScore: 70,
      ...scoringResultTail,
    } as never);

    const frames = makeDummyFrames(MIN_FRAMES_REQUIRED - 1);

    await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "first-step-acceleration",
      source: "upload",
      cameraAngle: "side",
      poseFrames: frames,
    });

    expect(mockedOrchestrate).toHaveBeenCalledWith(
      expect.not.objectContaining({ rawPayload: expect.anything() }),
      { isDemoMode: false }
    );
    expect(mockedOrchestrate).toHaveBeenCalledWith(
      expect.objectContaining({ repId: REP_CAPTURE_ID }),
      { isDemoMode: false }
    );
  });
});

// ─── 6. analyzeRepAction — invalid movement ID rejection ──────────────────────

describe("analyzeRepAction — invalid movement rejection", () => {
  it("throws before touching DB when movement ID is invalid", async () => {
    mockedCreateClient.mockResolvedValue(makeAuthClient() as never);

    const bad = await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "squat" as never,
      source: "upload",
      cameraAngle: "side",
    });
    expect(bad.success).toBe(false);
    if (bad.success) throw new Error("unexpected");
    expect(bad.error.code).toBe("VALIDATION_ERROR");

    expect(mockedUpdateRepCapture).not.toHaveBeenCalled();
    expect(mockedOrchestrate).not.toHaveBeenCalled();
  });
});

// ─── 7. Processing handoff — "processing" stamp before analysis ───────────────

describe("analyzeRepAction — processing handoff", () => {
  it("runs the video pipeline (not a bare processing stamp) when storage coordinates exist", async () => {
    mockedUpdateRepCapture.mockResolvedValue(undefined as never);
    mockedCreateClient.mockResolvedValue(makeAuthClientForVideoAnalyzeResult() as never);
    mockedOrchestrate.mockReturnValue({
      repId: REP_CAPTURE_ID,
      movementId: "basic-jump-takeoff",
      totalScore: 65,
      qualityScore: 63,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 72,
      confidenceRating: { score: 72, level: "medium", requiresReview: false, reasons: [] },
      band: "developing",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "retry",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "basic-jump-takeoff",
      source: "upload",
      cameraAngle: "front",
      videoPath: "a/s/r/clip.mp4",
      storageBucket: "rep-videos",
    });

    expect(mockedRunVideoPipeline).toHaveBeenCalledWith(
      expect.anything(),
      REP_CAPTURE_ID,
      expect.objectContaining({ expectedAthleteId: ATHLETE_ID })
    );
    const processingCall = mockedUpdateRepCapture.mock.calls.find(
      (args) =>
        (args[2] as Record<string, unknown>)?.analysis_status === "processing"
    );
    expect(processingCall).toBeUndefined();
  });

  it("returns the correct outcome shape for use by the processing page", async () => {
    mockedUpdateRepCapture.mockResolvedValue(undefined as never);
    mockedCreateClient.mockResolvedValue(makeAuthClient() as never);
    mockedOrchestrate.mockReturnValue({
      repId: REP_CAPTURE_ID,
      movementId: "landing-mechanics",
      totalScore: 77,
      qualityScore: 75,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 83,
      confidenceRating: { score: 83, level: "high", requiresReview: false, reasons: [] },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "next_session",
      provider: "production",
      adapterId: "production-v1",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    } as never);

    const result = await analyzeRepAction({
      repCaptureId: REP_CAPTURE_ID,
      sessionId: SESSION_ID,
      movementId: "landing-mechanics",
      source: "upload",
      cameraAngle: "side",
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        repCaptureId: REP_CAPTURE_ID,
        repAnalysisId: "analysis-uuid-b02",
        totalScore: 77,
        confidenceLevel: "high",
        requiresReview: false,
      },
    });
  });
});

// ─── 8. Session creation — startSessionAction ─────────────────────────────────

describe("startSessionAction — session creation", () => {
  it("inserts a session row with movement_id and source 'athlete_app'", async () => {
    const sessionRow = {
      id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      coach_id: null,
      team_id: null,
      mission_id: null,
      movement_id: "first-step-acceleration",
      status: "active",
      source: "athlete_app",
      camera_angle: null,
      started_at: new Date().toISOString(),
      ended_at: null,
      device_metadata: {},
      session_summary: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    mockedCreateSession.mockResolvedValueOnce(sessionRow as never);
    mockedCreateClient.mockResolvedValue(makeAuthClient() as never);

    const sessionId = await startSessionAction("first-step-acceleration");

    expect(sessionId).toBe(SESSION_ID);
    expect(mockedCreateSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        athlete_id: ATHLETE_ID,
        movement_id: "first-step-acceleration",
        status: "active",
        source: "athlete_app",
      })
    );
  });

  it("creates sessions for all four Phase-1 movement IDs", async () => {
    const movements = [
      "first-step-acceleration",
      "sprint-mechanics",
      "basic-jump-takeoff",
      "landing-mechanics",
    ] as const;

    for (const movementId of movements) {
      const sessionRow = {
        id: `session-${movementId}`,
        athlete_id: ATHLETE_ID,
        coach_id: null,
        team_id: null,
        mission_id: null,
        movement_id: movementId,
        status: "active",
        source: "athlete_app",
        camera_angle: null,
        started_at: new Date().toISOString(),
        ended_at: null,
        device_metadata: {},
        session_summary: {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      mockedCreateSession.mockResolvedValueOnce(sessionRow as never);
      mockedCreateClient.mockResolvedValue(makeAuthClient() as never);

      const sessionId = await startSessionAction(movementId);
      expect(sessionId).toBe(`session-${movementId}`);
    }
  });

  it("returns session id for athlete even when mission bootstrap would fail", async () => {
    const sessionRow = {
      id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      coach_id: null,
      team_id: null,
      mission_id: null,
      movement_id: "first-step-acceleration",
      status: "active",
      source: "athlete_app",
      camera_angle: null,
      started_at: new Date().toISOString(),
      ended_at: null,
      device_metadata: {},
      session_summary: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    mockedCreateSession.mockResolvedValueOnce(sessionRow as never);
    mockedCreateClient.mockResolvedValue(makeAuthClient(ATHLETE_ID, null, "athlete") as never);

    const sessionId = await startSessionAction("first-step-acceleration");

    expect(sessionId).toBe(SESSION_ID);
    expect(mockedCreateMission).not.toHaveBeenCalled();
  });

  it("bootstraps mission for coach users when movement has no active mission", async () => {
    const coachId = "coach-upload-001";
    const sessionRow = {
      id: "session-coach-001",
      athlete_id: coachId,
      coach_id: null,
      team_id: null,
      mission_id: null,
      movement_id: "sprint-mechanics",
      status: "active",
      source: "athlete_app",
      camera_angle: null,
      started_at: new Date().toISOString(),
      ended_at: null,
      device_metadata: {},
      session_summary: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    mockedCreateSession.mockResolvedValueOnce(sessionRow as never);
    mockedListAthleteMissions.mockResolvedValueOnce([]);
    mockedCreateClient.mockResolvedValue(makeAuthClient(coachId, null, "coach") as never);

    const sessionId = await startSessionAction("sprint-mechanics");

    expect(sessionId).toBe("session-coach-001");
    expect(mockedCreateMission).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        athlete_id: coachId,
        coach_id: coachId,
        movement_id: "sprint-mechanics",
        goal_type: "score_target",
      })
    );
  });

  it("still returns session id for coach if mission bootstrap throws", async () => {
    const coachId = "coach-upload-002";
    const sessionRow = {
      id: "session-coach-002",
      athlete_id: coachId,
      coach_id: null,
      team_id: null,
      mission_id: null,
      movement_id: "landing-mechanics",
      status: "active",
      source: "athlete_app",
      camera_angle: null,
      started_at: new Date().toISOString(),
      ended_at: null,
      device_metadata: {},
      session_summary: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mockedCreateSession.mockResolvedValueOnce(sessionRow as never);
    mockedListAthleteMissions.mockResolvedValueOnce([]);
    mockedCreateMission.mockRejectedValueOnce(new Error("coach-only mission insert"));
    mockedCreateClient.mockResolvedValue(makeAuthClient(coachId, null, "coach") as never);

    const sessionId = await startSessionAction("landing-mechanics");

    expect(sessionId).toBe("session-coach-002");
    expect(warnSpy).toHaveBeenCalledWith(
      "[startSessionAction] mission bootstrap failed; session still created",
      expect.objectContaining({
        userId: coachId,
        movementId: "landing-mechanics",
      })
    );
    warnSpy.mockRestore();
  });
});

// ─── 9. Storage path helpers — regression ─────────────────────────────────────

describe("Storage path helpers — B-02 regression", () => {
  it("video path format: {athleteId}/{sessionId}/{repId}/{filename}", () => {
    const path = buildRepVideoPath({
      athleteId: ATHLETE_ID,
      sessionId: SESSION_ID,
      repId: REP_CAPTURE_ID,
      filename: "sprint-clip.mp4",
    });
    expect(path).toBe(`${ATHLETE_ID}/${SESSION_ID}/${REP_CAPTURE_ID}/sprint-clip.mp4`);
  });

  it("thumbnail path format: {athleteId}/{sessionId}/{repId}/thumbnail/{filename}", () => {
    const path = buildRepThumbnailPath({
      athleteId: ATHLETE_ID,
      sessionId: SESSION_ID,
      repId: REP_CAPTURE_ID,
      filename: "frame-01.jpg",
    });
    expect(path).toBe(`${ATHLETE_ID}/${SESSION_ID}/${REP_CAPTURE_ID}/thumbnail/frame-01.jpg`);
  });

  it("special characters are sanitized in filenames", () => {
    const path = buildRepVideoPath({
      athleteId: "a",
      sessionId: "s",
      repId: "r",
      filename: "My Rep #1 (Final).MP4",
    });
    expect(path).toBe("a/s/r/my-rep--1--final-.mp4");
  });
});
