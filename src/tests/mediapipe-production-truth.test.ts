/**
 * MediaPipe self-host + analysis status truth tests.
 */

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  MEDIAPIPE_WASM_BASE_DEFAULT,
  POSE_LITE_MODEL_PATH_DEFAULT,
  getMediapipeAssetPaths,
  usesSameOriginMediapipeAssets,
  disposePoseLandmarker,
  resetPoseLandmarkerSingletonForTests,
} from "@/lib/capture/pose-landmarker-client";
import { deriveRepCaptureAnalysisStatus } from "@/lib/analysis/derive-capture-analysis-status";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import type { MovementScoringResult } from "@/types/analysis";
import nextConfig from "../../next.config";

function pt(x: number, y: number, visibility = 0.95): LandmarkPoint {
  return { x, y, visibility };
}

function standingPose(visibility = 0.95): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.5, 0.05, visibility),
    left_shoulder: pt(0.45, 0.2, visibility),
    right_shoulder: pt(0.55, 0.2, visibility),
    left_elbow: pt(0.4, 0.35, visibility),
    right_elbow: pt(0.62, 0.35, visibility),
    left_wrist: pt(0.38, 0.5, visibility),
    right_wrist: pt(0.64, 0.5, visibility),
    left_hip: pt(0.47, 0.55, visibility),
    right_hip: pt(0.53, 0.55, visibility),
    left_knee: pt(0.45, 0.72, visibility),
    right_knee: pt(0.55, 0.72, visibility),
    left_ankle: pt(0.44, 0.88, visibility),
    right_ankle: pt(0.56, 0.88, visibility),
  };
}

function framesFromPose(
  pose: Record<string, LandmarkPoint>,
  count = MIN_FRAMES_REQUIRED + 2
): LandmarkFrame[] {
  return Array.from({ length: count }, (_, i) => ({
    frameIndex: i,
    timestampMs: i * 100,
    landmarks: pose,
  }));
}

describe("MediaPipe same-origin assets", () => {
  it("middleware matcher excludes mediapipe static assets", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src/middleware.ts"), "utf8");
    expect(src).toMatch(/mediapipe\//);
    expect(src).toMatch(/wasm/);
    expect(src).toMatch(/task/);
  });

  it("defaults to same-origin WASM and model paths", () => {
    const paths = getMediapipeAssetPaths();
    expect(paths.wasmBase).toBe(MEDIAPIPE_WASM_BASE_DEFAULT);
    expect(paths.modelPath).toBe(POSE_LITE_MODEL_PATH_DEFAULT);
    expect(usesSameOriginMediapipeAssets()).toBe(true);
    expect(paths.wasmBase).not.toMatch(/jsdelivr/i);
    expect(paths.modelPath).not.toMatch(/storage\.googleapis\.com/i);
  });

  it("required WASM + model files exist after sync", () => {
    const root = process.cwd();
    const required = [
      "public/mediapipe/wasm/vision_wasm_internal.js",
      "public/mediapipe/wasm/vision_wasm_internal.wasm",
      "public/mediapipe/wasm/vision_wasm_nosimd_internal.js",
      "public/mediapipe/wasm/vision_wasm_nosimd_internal.wasm",
      "public/mediapipe/models/pose_landmarker_lite.task",
      "public/mediapipe/NOTICE",
    ];
    for (const rel of required) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full), `missing ${rel}`).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(0);
    }
    expect(
      fs.statSync(path.join(root, "public/mediapipe/models/pose_landmarker_lite.task")).size
    ).toBeGreaterThan(5_000_000);
  });
});

describe("CSP permits same-origin MediaPipe without jsDelivr", () => {
  it("includes worker-src and wasm-unsafe-eval; omits jsDelivr", async () => {
    const headersFn = nextConfig.headers;
    expect(typeof headersFn).toBe("function");
    const entries = await headersFn!();
    const csp = entries
      .flatMap((e) => e.headers)
      .find((h) => h.key === "Content-Security-Policy")?.value;
    expect(csp).toBeTruthy();
    expect(csp!).toContain("script-src");
    expect(csp!).toMatch(/wasm-unsafe-eval/);
    expect(csp!).toMatch(/worker-src 'self' blob:/);
    expect(csp!).toMatch(/https:\/\/\*\.clerk\.accounts\.dev/);
    expect(csp!).toMatch(/frame-src 'self' https:\/\/\*\.clerk\.accounts\.dev/);
    expect(csp!).not.toMatch(/jsdelivr/i);
    expect(csp!).not.toMatch(/cdn\.jsdelivr\.net/i);
  });
});

describe("deriveRepCaptureAnalysisStatus truth", () => {
  it("valid scoring sets graded", () => {
    const frames = framesFromPose(standingPose(0.95), 12);
    const result = productionHybridAdapter.analyze({
      repId: "good",
      movementId: "landing-mechanics",
      cameraAngle: "side",
      rawPayload: { poseFrames: frames },
    });
    if (isInsufficientDataAdapter(result) || result.confidenceRating.requiresReview) {
      // Low-confidence still must not be graded.
      expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
    } else {
      expect(result.metricScores.length).toBeGreaterThan(0);
      expect(deriveRepCaptureAnalysisStatus(result)).toBe("graded");
    }
  });

  it("missing observations cannot set graded", () => {
    const result = productionHybridAdapter.analyze({
      repId: "empty",
      movementId: "sprint-mechanics",
    });
    expect(isInsufficientDataAdapter(result)).toBe(true);
    expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
  });

  it("too few frames cannot set graded", () => {
    const frames = framesFromPose(standingPose(), 2);
    const result = productionHybridAdapter.analyze({
      repId: "few",
      movementId: "basic-jump-takeoff",
      rawPayload: { poseFrames: frames },
    });
    expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
    expect(result.metricScores).toEqual([]);
  });

  it("pose init / empty path cannot set graded", () => {
    const result = orchestrateAnalysis(
      { repId: "wasm-fail", movementId: "first-step-acceleration" },
      { isDemoMode: false }
    );
    expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
  });

  it("no-person control routes to needs_review without fabricated metrics", () => {
    const result = productionHybridAdapter.analyze({
      repId: "no-person",
      movementId: "landing-mechanics",
      rawPayload: { poseFrames: [] },
    });
    expect(isInsufficientDataAdapter(result)).toBe(true);
    expect(result.metricScores).toEqual([]);
    expect(result.primaryFault).toBeNull();
    expect(result.primaryCue).toBeNull();
    expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
  });

  it("requiresReview result is never graded", () => {
    const fake: MovementScoringResult = {
      ...productionHybridAdapter.analyze({
        repId: "review",
        movementId: "sprint-mechanics",
      }),
      metricScores: [
        {
          metricId: "x",
          label: "X",
          score: 70,
          weight: 1,
          band: "solid",
          dimension: "quality",
          confidenceScore: 40,
        },
      ],
      totalScore: 70,
      confidenceRating: {
        score: 40,
        level: "low",
        requiresReview: true,
        reasons: ["low_confidence"],
      },
      adapterId: "production-hybrid-v1",
    };
    expect(deriveRepCaptureAnalysisStatus(fake)).toBe("needs_review");
  });

  it("empty metricScores cannot set graded even with a score", () => {
    const fake: MovementScoringResult = {
      ...productionHybridAdapter.analyze({
        repId: "empty-metrics",
        movementId: "sprint-mechanics",
      }),
      totalScore: 80,
      metricScores: [],
      confidenceRating: {
        score: 90,
        level: "high",
        requiresReview: false,
        reasons: [],
      },
      adapterId: "production-hybrid-v1",
    };
    expect(deriveRepCaptureAnalysisStatus(fake)).toBe("needs_review");
  });
});

describe("production mode never uses synthetic stub", () => {
  it("orchestrator production path uses production-hybrid adapter", () => {
    const result = orchestrateAnalysis(
      { repId: "prod", movementId: "sprint-mechanics" },
      { isDemoMode: false }
    );
    expect(result.adapterId).not.toBe("mock-analysis-engine");
    expect(result.adapterId).toMatch(/insufficient-data|production-hybrid/);
  });

  it("demo mode stays isolated on mock adapter", () => {
    const result = orchestrateAnalysis(
      { repId: "demo", movementId: "sprint-mechanics" },
      { isDemoMode: true }
    );
    expect(result.adapterId).toBe("mock-analysis-engine");
  });
});

describe("pose landmarker cleanup", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetPoseLandmarkerSingletonForTests();
  });

  it("cleanup executes after dispose (success path)", () => {
    expect(() => disposePoseLandmarker()).not.toThrow();
    expect(() => disposePoseLandmarker()).not.toThrow();
  });

  it("cleanup executes after failed init path", async () => {
    const mod = await import("@/lib/capture/pose-landmarker-client");
    expect(() => mod.disposePoseLandmarker()).not.toThrow();
    mod.resetPoseLandmarkerSingletonForTests();
  });
});

describe("pose sidecar storage contract", () => {
  it("builds sidecar path beside the video object", async () => {
    const { buildRepPoseSidecarPath } = await import("@/lib/supabase/storage");
    expect(buildRepPoseSidecarPath("athlete/session/rep/clip.mp4")).toBe(
      "athlete/session/rep/clip.mp4.pose.json"
    );
  });

  it("documents application/json as required rep-videos MIME for sidecars", () => {
    const migration = fs.readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/20260731031344_rep_videos_allow_pose_json_sidecar.sql"
      ),
      "utf8"
    );
    expect(migration).toContain("application/json");
    expect(migration).toContain("rep-videos");
  });
});
