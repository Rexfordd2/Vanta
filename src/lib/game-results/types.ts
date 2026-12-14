/**
 * Game-specific results (Vanta V2, behind the V2 flag).
 *
 * Each camera game shows the one result its rules decide on, the measurements those
 * rules care about, and the proof behind them. The same full measurement record sits
 * behind every game; only what's shown changes. Nothing here is stored.
 */
import type { CameraView } from "@/lib/motion-capture/types";
import type { ObjectiveId } from "@/lib/scoring-v2/types";

export const GAME_RESULTS_VERSION = "vanta.game-results.v1.0" as const;

/**
 * What kind of evidence a value rests on, which decides whether it could settle a close
 * contest: counts and rhythm are the strongest; frame-timed durations need high frame
 * rates; joint angles and technique scores carry pose error; React is timed by the phone.
 */
export type SettleClass = "count" | "rhythm" | "timing" | "angle" | "score" | "device_clock";

/** exact: ranked by the value. tiers: ranked in broad bands only. unranked: shown, not ranked. */
export type RankBasis = "exact" | "tiers" | "unranked";

export type GameMetricRef =
  | { kind: "metric"; id: string; reps?: "max" | "min" | "mean" }
  | { kind: "objective"; id: ObjectiveId }
  | { kind: "overall" };

export interface GameMetricSpec {
  ref: GameMetricRef;
  label: string;
  settle: SettleClass;
  /** For timing values: the frame rate below which the value is an estimate. */
  estimateBelowHz?: number;
}

export interface GameResultDefinition {
  /** arcade:<challengeId> or arena:<slug>:<option or objective>. */
  key: string;
  game: string;
  /** The game's rules, in a sentence. */
  rules: string;
  headline: GameMetricSpec & { higherIsBetter: boolean };
  metrics: GameMetricSpec[];
  rank: RankBasis;
  capture: {
    minHz: number;
    views?: CameraView[];
    needsBeats?: boolean;
    /** Plain-language setup rules a fair attempt must meet. */
    rules: string[];
  };
  /** Measurement profile the game uses, when it differs from what the challenge id resolves to. */
  measurementProfileId?: string;
  /** Things this game can't show from a phone, said plainly. */
  notes: string[];
}

export type ValueStatus = "measured" | "unavailable" | "withheld" | "review";

export interface GameResultValue {
  label: string;
  value: number | null;
  unit: string | null;
  display: string;
  status: ValueStatus;
  reason?: string;
  /** Frame rate too low for this timing, or contacts estimated from foot position. */
  estimate: boolean;
  plusMinus?: string;
  settle: SettleClass;
  evidenceMs: number[];
}

export interface GameCaptureCheck {
  label: string;
  ok: boolean | null;
  detail: string;
}

export type SettleLevel = "strongest" | "not_yet" | "same_phone_only";

export interface GameResultView {
  version: typeof GAME_RESULTS_VERSION;
  key: string;
  game: string;
  rules: string;
  rank: RankBasis;
  tier: { label: string; basis: string } | null;
  headline: GameResultValue;
  metrics: GameResultValue[];
  /** Whether this result could settle a close contest today, and why. */
  settle: { level: SettleLevel; label: string; reasons: string[] };
  capture: { met: boolean; checks: GameCaptureCheck[]; rules: string[] };
  moments: Array<{ tMs: number; label: string }>;
  reference: {
    measurementProfile: string;
    measurementVersion: string;
    scoringProfile: string | null;
    scoringVersion: string | null;
    rulesVersion: string;
    sampleRateHz: number;
    view: string;
    confidence: { score: number; level: string } | null;
    beats: string | null;
  };
  notes: string[];
}
