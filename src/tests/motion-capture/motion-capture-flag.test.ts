import { describe, expect, it } from "vitest";

import {
  FLAGS,
  isVercelProductionDeployment,
  resolveV2MotionCaptureFlag,
} from "@/config/feature-flags";

describe("V2 motion capture flag", () => {
  it("is off by default", () => {
    expect(FLAGS.v2MotionCapture).toBe(false);
    expect(resolveV2MotionCaptureFlag(undefined, false)).toBe(false);
  });

  it("can be enabled for development", () => {
    expect(resolveV2MotionCaptureFlag("true", false)).toBe(true);
  });

  it("cannot be enabled on a production deployment", () => {
    expect(resolveV2MotionCaptureFlag("true", true)).toBe(false);
    expect(isVercelProductionDeployment({ NEXT_PUBLIC_VERCEL_ENV: "production" })).toBe(true);
    expect(isVercelProductionDeployment({ VERCEL_ENV: "preview" })).toBe(false);
  });

  it("leaves the existing capture defaults untouched", () => {
    expect(FLAGS.liveCamera).toBe(false);
    expect(FLAGS.clientPoseExtraction).toBe(true);
  });
});
