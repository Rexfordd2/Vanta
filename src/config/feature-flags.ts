/**
 * Vanta Feature Flags
 *
 * Typed feature flags with environment variable overrides.
 * Defaults represent the safe "production off" state.
 *
 * Override in .env.local for local dev:
 *   NEXT_PUBLIC_DEMO_MODE=true
 *   NEXT_PUBLIC_BILLING_ENABLED=true
 *   NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK=false
 *   NEXT_PUBLIC_ENABLE_GAME_MODE=true
 *   NEXT_PUBLIC_ENABLE_LIVE_CAMERA=true — opt-in live record (off by default)
 *   NEXT_PUBLIC_CLIENT_POSE=false — disable MediaPipe landmark extraction before analyze
 *   NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES=true — adults-only live camera Arena games (needs live camera too)
 *   NEXT_PUBLIC_ENABLE_REACT_BODY_INPUT=true — Tap or Body choice on the React game (adults only; needs live movement games too)
 *   NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH=true — on-screen form cues on the Grade live camera (adults only; needs live camera too)
 *   NEXT_PUBLIC_ENABLE_LIVE_COACH_ENGINE=true — the live coach engine in place of the v1 form coach (needs the form coach switch)
 *   NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL=true — lets unvalidated exercises give live feedback (preview testing only)
 *   NEXT_PUBLIC_ENABLE_SOLO_MODE=true — solo hub, 3-tap setup and no-coach results for athletes without a team (preview testing)
 */

function envBoolValue(val: string | undefined, defaultValue: boolean): boolean {
  if (val === undefined || val === "") return defaultValue;
  return val === "true" || val === "1";
}

export interface FeatureFlags {
  /**
   * Demo mode — bypasses auth and surfaces seeded demonstration data.
   * Used for product demos and walkthroughs.
   * Default: false
   */
  demoMode: boolean;

  /**
   * Manual review fallback — routes low-confidence / unusable clips to the
   * coach review queue instead of inventing metric scores.
   * Default: true (production-safe; coaches review uncertain reps)
   */
  manualReviewFallback: boolean;

  /**
   * Billing enabled — gates paid-plan features (team management, exports,
   * advanced analytics). When false, all features are accessible.
   * Default: false (MVP ships without billing gate)
   */
  billingEnabled: boolean;

  /**
   * Game mode (MVP5) enabled — surfaces optional trials/challenge UX.
   * Default: false (kept out of closed-beta readiness requirements)
   */
  gameMode: boolean;

  /**
   * Run lightweight MediaPipe pose sampling in the athlete browser before grading.
   * When false or when WASM fails, the server falls back to low-confidence/manual-review routing.
   * Default: true
   */
  clientPoseExtraction: boolean;

  /**
   * Live camera capture on Grade. Disabled by default until restart-loop / cleanup
   * QA is signed off. Upload-from-camera-roll remains the supported path.
   * Default: false
   */
  liveCamera: boolean;

  /**
   * Live movement games: Arena games played with the live camera in real time
   * (Collapse runner first). Adults-only beta. Only takes effect when liveCamera
   * is also on. Nothing is recorded; runs save as practice and are not ranked.
   * Default: false
   */
  liveMovementGames: boolean;

  /**
   * React body input: a Tap or Body choice on the React game. Body plays the
   * Move on Cue trials (step left, step right, jump) with the live camera.
   * Adults-only beta, practice only. Only takes effect when live movement
   * games are on. Tap play and scoring do not change either way.
   * Default: false
   */
  reactBodyInput: boolean;

  /**
   * Live form coach: short on-screen cues on the Grade screen's live camera,
   * drawn from Vanta's existing fault and cue registries. Adults-only beta.
   * Only takes effect when liveCamera is also on. Text only (no sound), and
   * nothing it sees is saved or changes the grade.
   * Default: false
   */
  liveFormCoach: boolean;

  /**
   * Live Beat v2: the Live Beat screen for Beat Drop and Just Lift, with a
   * choice of squat, jump or alternating side step, a click track tied to the
   * camera clock, pause, streaks and full timing results. Adults-only beta,
   * practice only, nothing saved. Only takes effect when live movement games
   * are on. With it off, Beat Drop keeps the first Live Beat (squats only).
   * Default: false
   */
  liveBeat: boolean;

  /**
   * Live coach engine: replaces the v1 form coach on the Grade live camera
   * with rep-aware cue selection, optional spoken or haptic cues and a set
   * summary. Only takes effect when the live form coach (and so the live
   * camera) is on, so it inherits the adults-only gate.
   * Default: false
   */
  liveCoachEngine: boolean;

  /**
   * Lets the live coach give feedback for exercises that are not validated on
   * physical devices yet. Preview testing only; never for production until
   * docs/camera/live-coach-engine.md records device evidence per exercise.
   * Default: false
   */
  liveCoachExperimental: boolean;

  /**
   * Voice lab (preview only): /app/voice-lab, where voice commands are tried
   * with typed or tapped phrases through the mock adapter. It never uses the
   * microphone. NEXT_PUBLIC_ENABLE_VOICE_LAB, default false.
   */
  voiceLab: boolean;

  /**
   * Live voice commands. Reserved: even when true, the browser adapter stays
   * off until LIVE_MICROPHONE_APPROVED is changed in a reviewed pull request
   * and the microphone Permissions-Policy is changed for previews.
   * NEXT_PUBLIC_ENABLE_VOICE_COMMANDS, default false.
   */
  voiceCommands: boolean;

  /**
   * Rep Analysis (preview testing): /app/grade/rep-analysis, a rep-by-rep
   * read of a clip the athlete picks, on the device. Adults only. Exercises
   * whose live coach is experimental also need liveCoachExperimental.
   * Nothing is uploaded or saved. NEXT_PUBLIC_ENABLE_REP_ANALYSIS, default false.
   */
  repAnalysis: boolean;

  /**
   * Movement Lab (preview testing): /app/grade/movement-lab, an ideas deck and
   * a provisional general grade for any movement, read on the device. Adults
   * only. Personal bests stay in this browser; nothing is uploaded or saved to
   * the athlete's record. NEXT_PUBLIC_ENABLE_MOVEMENT_LAB, default false.
   */
  movementLab: boolean;

  /**
   * Solo mode (preview testing): for athletes training on their own. When the
   * signed-in athlete has no team (so no coach), Today shows a solo hub
   * (Grade a movement, Train to music, Play), /app/start offers a 3-tap setup
   * and first session, and results that would wait on coach review are shown
   * as provisional with a retry instead. Choices stay in this browser; nothing
   * new is saved to the database. Athletes with a coach see no change.
   * NEXT_PUBLIC_ENABLE_SOLO_MODE, default false.
   */
  soloMode: boolean;
}

export const FLAGS: FeatureFlags = {
  demoMode: envBoolValue(process.env.NEXT_PUBLIC_DEMO_MODE, false),
  manualReviewFallback: envBoolValue(process.env.NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK, true),
  billingEnabled: envBoolValue(process.env.NEXT_PUBLIC_BILLING_ENABLED, false),
  gameMode: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_GAME_MODE, false),
  clientPoseExtraction: envBoolValue(process.env.NEXT_PUBLIC_CLIENT_POSE, true),
  liveCamera: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_CAMERA, false),
  liveMovementGames: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES, false),
  reactBodyInput: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_REACT_BODY_INPUT, false),
  liveFormCoach: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH, false),
  liveBeat: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_BEAT, false),
  liveCoachEngine: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_COACH_ENGINE, false),
  liveCoachExperimental: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL, false),
  voiceLab: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_VOICE_LAB, false),
  voiceCommands: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_VOICE_COMMANDS, false),
  repAnalysis: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_REP_ANALYSIS, false),
  movementLab: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_MOVEMENT_LAB, false),
  soloMode: envBoolValue(process.env.NEXT_PUBLIC_ENABLE_SOLO_MODE, false),
};

/** Live movement games need both the live camera and their own switch. */
export function liveMovementGamesEnabled(flags: Pick<FeatureFlags, "liveCamera" | "liveMovementGames"> = FLAGS): boolean {
  return flags.liveCamera && flags.liveMovementGames;
}

/** The React game's Body choice needs live movement games and its own switch. */
export function reactBodyInputEnabled(
  flags: Pick<FeatureFlags, "liveCamera" | "liveMovementGames" | "reactBodyInput"> = FLAGS
): boolean {
  return liveMovementGamesEnabled(flags) && flags.reactBodyInput;
}

/** The Grade live form coach needs the live camera and its own switch. */
export function liveFormCoachEnabled(
  flags: Pick<FeatureFlags, "liveCamera" | "liveFormCoach"> = FLAGS
): boolean {
  return flags.liveCamera && flags.liveFormCoach;
}

/** The live coach engine needs the live form coach (and so the live camera). */
export function liveCoachEngineEnabled(
  flags: Pick<FeatureFlags, "liveCamera" | "liveFormCoach" | "liveCoachEngine"> = FLAGS
): boolean {
  return liveFormCoachEnabled(flags) && flags.liveCoachEngine;
}

/** Live Beat v2 needs live movement games and its own switch. */
export function liveBeatEnabled(
  flags: Pick<FeatureFlags, "liveCamera" | "liveMovementGames" | "liveBeat"> = FLAGS
): boolean {
  return liveMovementGamesEnabled(flags) && flags.liveBeat;
}

/**
 * Server-side only flags (not prefixed with NEXT_PUBLIC_).
 * Accessible in Server Components, API routes, and server actions.
 */
export const SERVER_FLAGS = {
  enableDebugLogging: envBoolValue(process.env.ENABLE_DEBUG_LOGGING, false),
  skipAnalysisCache: envBoolValue(process.env.SKIP_ANALYSIS_CACHE, false),
} as const;

export type FlagKey = keyof FeatureFlags;
