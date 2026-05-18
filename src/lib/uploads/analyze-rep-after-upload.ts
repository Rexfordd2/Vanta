/**
 * Sync-only helper: runs `analyzeRepAction` (one server round-trip) with optional
 * browser pose frames. Production uploads should prefer storage stamp +
 * `triggerRepAnalysisFromCaptureAction` so heavy work runs in the server pipeline.
 */

import {
  analyzeRepAction,
  type AnalyzeRepInput,
  type SubmitRepResult,
} from "@/app/app/actions";
import type { ApiResult } from "@/lib/server/api-result-types";
import { FLAGS } from "@/config/feature-flags";
import { extractClientPoseFramesFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";

export type AnalyzeUploadedRepInput = Omit<AnalyzeRepInput, "poseFrames"> & {
  /** Source video used for landmark sampling (already uploaded independently). */
  videoFile?: File;
};

/** Runs graded analysis including optional MediaPipe landmarks when configured. */
export async function analyzeRepAfterUploadWithClientPose(
  input: AnalyzeUploadedRepInput
): Promise<ApiResult<SubmitRepResult>> {
  const { videoFile, ...rest } = input;
  let poseFrames: AnalyzeRepInput["poseFrames"];

  if (videoFile && FLAGS.clientPoseExtraction && !FLAGS.demoMode) {
    const frames = await extractClientPoseFramesFromVideoFile(videoFile);
    if (frames.length >= MIN_FRAMES_REQUIRED) {
      poseFrames = frames;
    }
  }

  return analyzeRepAction({ ...rest, poseFrames });
}
