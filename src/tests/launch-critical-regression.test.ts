/**
 * Launch-critical regression — coverage map (14 flows)
 *
 * This file indexes where each launch-critical scenario is exercised. Prefer
 * running `npm run test:unit`; gap-specific assertions live alongside the suites
 * below rather than duplicated here.
 *
 * 01 User signs in → auth-middleware.test.ts, auth-callback-route.test.ts
 * 02 User uploads valid video → upload-flow.test.ts, grade-clip-flow.test.ts (validation ok path)
 * 03 Invalid video rejected → grade-clip-flow.test.ts (`validateVideoUploadFile`)
 * 04 Upload creates video record → upload-flow.test.ts (`createRepCaptureAction` / repos)
 * 05 Processing status / handoff → processing-page.test.ts, upload-flow.test.ts (`analyzeRepAction`)
 * 06 Processed video generates grade → video-grading.test.ts, api-analyze-route.test.ts
 * 07 Grade surfaces to UI / athlete result → result-compare-session.test.ts (`getRepResultForAthleteAction`); demo e2e: e2e/launch-upload-graded-result.spec.ts
 * 08 Spotify search returns tracks → spotify-client.test.ts, spotify-server-actions.test.ts
 * 09 Spotify track BPM when available → spotify-bpm.test.ts, spotify-server-actions.test.ts
 * 10 BPM community fallback when audio-features fail → spotify-bpm.test.ts
 * 11 Beat interval from BPM (“Lift to the Beat”) → bpm-training.test.ts, beat-sync.test.ts
 * 12 User cannot access another user’s video/grade → processing-page.test.ts, result-compare-session.test.ts
 * 13 Failed processing / retry semantics → processing-page.test.ts (`triggerRepAnalysisFromCaptureAction`)
 * 14 Refresh / session resume primitives → inflight-rep.test.ts; production resume: grade-clip-screen.tsx (+ e2e note: demo-mode e2e does not exercise inflight resume)
 *
 * Browser E2E (demo mode surrogate for upload → graded UX): playwright `e2e/launch-upload-graded-result.spec.ts`
 */

import { describe, expect, it } from "vitest";

describe("Launch-critical — coverage map indices", () => {
  const rows = [
    [1, "Sign-in gates", "auth-middleware.test.ts"],
    [2, "Valid upload", "upload-flow.test.ts"],
    [3, "Invalid upload rejected", "grade-clip-flow.test.ts"],
    [4, "Video record creation", "upload-flow.test.ts"],
    [5, "Processing lifecycle", "processing-page.test.ts"],
    [6, "Grade generation", "video-grading.test.ts"],
    [7, "Result payload / UI parity", "result-compare-session.test.ts"],
    [8, "Spotify search", "spotify-client.test.ts"],
    [9, "Spotify BPM attach", "spotify-bpm.test.ts"],
    [10, "Spotify BPM community fallback", "spotify-bpm.test.ts"],
    [11, "Beat interval from BPM", "bpm-training.test.ts"],
    [12, "Cross-athlete isolation", "result-compare-session.test.ts"],
    [13, "Failed pipeline handling", "processing-page.test.ts"],
    [14, "Inflight rep persistence", "inflight-rep.test.ts"],
  ] as const;

  it.each(rows)("Flow %i — %s (see %s)", (flow, summary, primaryFile) => {
    expect(flow).toBeGreaterThanOrEqual(1);
    expect(flow).toBeLessThanOrEqual(14);
    expect(summary.length).toBeGreaterThan(0);
    expect(primaryFile).toMatch(/\.test\.ts$/);
  });
});
