import type { CommandPolicy, VoiceCommand } from "./voice-control";

/**
 * Which voice commands each Vanta screen state allows, and how each is
 * handled. Every command listed here also has a tap button on that screen.
 *
 * Rules that protect recordings and saved results:
 * - Starting a recording is "countdown": the screen shows its countdown and a
 *   tap or "stop" / "cancel" ends it before anything is recorded.
 * - "stop" while recording ends the recording but never grades, uploads or
 *   saves it. Grading stays a tap on Stop & Grade or Use clip.
 * - Anything that throws away a recorded clip ("cancel" while recording or
 *   reviewing, "start" again on a recorded clip) needs a tap on Confirm.
 * - Ending a scored game run early needs a tap on Confirm, because the run's
 *   score would be shown and kept.
 * - Grading, uploading, saving and deleting are never voice commands.
 */
export type VantaVoiceContext =
  | "capture_ready"
  | "capture_countdown"
  | "capture_recording"
  | "capture_review"
  | "game_ready"
  | "game_playing"
  | "game_paused"
  | "game_over"
  | "workout_active"
  | "workout_paused";

export const VANTA_VOICE_POLICIES: Record<VantaVoiceContext, CommandPolicy> = {
  capture_ready: { start: "countdown", recalibrate: "immediate", repeat: "immediate" },
  capture_countdown: { stop: "immediate", cancel: "immediate" },
  capture_recording: { stop: "immediate", cancel: "confirm_by_tap" },
  capture_review: { start: "confirm_by_tap", cancel: "confirm_by_tap", repeat: "immediate" },
  game_ready: { start: "countdown", recalibrate: "immediate", repeat: "immediate" },
  game_playing: { pause: "immediate", repeat: "immediate", stop: "confirm_by_tap" },
  game_paused: { resume: "countdown", recalibrate: "immediate", repeat: "immediate", stop: "confirm_by_tap" },
  game_over: { start: "countdown", next: "immediate" },
  workout_active: { pause: "immediate", next: "immediate", repeat: "immediate", stop: "confirm_by_tap" },
  workout_paused: { resume: "immediate", next: "immediate", repeat: "immediate", stop: "confirm_by_tap" },
};

export const VANTA_VOICE_CONTEXT_LABELS: Record<VantaVoiceContext, string> = {
  capture_ready: "Grade camera, ready",
  capture_countdown: "Grade camera, countdown",
  capture_recording: "Grade camera, recording",
  capture_review: "Grade camera, clip recorded",
  game_ready: "Movement game, ready",
  game_playing: "Movement game, playing",
  game_paused: "Movement game, paused",
  game_over: "Movement game, run over",
  workout_active: "Workout, in a set",
  workout_paused: "Workout, paused",
};

/** What a confirmed or immediate command does on each screen, in plain words. */
export const VANTA_VOICE_EFFECTS: Partial<Record<VantaVoiceContext, Partial<Record<VoiceCommand, string>>>> = {
  capture_ready: {
    start: "Starts the countdown, then recording.",
    recalibrate: "Restarts body tracking.",
    repeat: "Reads the setup tip again.",
  },
  capture_countdown: { stop: "Ends the countdown. Nothing is recorded.", cancel: "Ends the countdown. Nothing is recorded." },
  capture_recording: {
    stop: "Stops recording. The clip waits for you to tap Stop & Grade or Use clip.",
    cancel: "Throws away this recording after you tap Confirm.",
  },
  capture_review: {
    start: "Records again and throws away this clip, after you tap Confirm.",
    cancel: "Throws away this clip after you tap Confirm.",
    repeat: "Reads the setup tip again.",
  },
  game_playing: { pause: "Pauses the run.", repeat: "Repeats the last cue.", stop: "Ends the run after you tap Confirm." },
  game_paused: { resume: "Resumes after a countdown.", stop: "Ends the run after you tap Confirm." },
  game_over: { start: "Starts another run after a countdown.", next: "Shows the next game." },
  workout_active: { next: "Moves to the next exercise.", stop: "Ends the workout after you tap Confirm." },
  workout_paused: { resume: "Resumes the workout.", stop: "Ends the workout after you tap Confirm." },
};

/** Commands that are never allowed by voice anywhere in Vanta. */
export const VANTA_NEVER_BY_VOICE = ["grade", "submit", "upload", "save", "delete", "share"] as const;
