/**
 * Body reaction session: runs a set of reaction trials from live tracker
 * frames. It knows nothing about cameras, React or scoring; the game feeds it
 * frames and tells it when the cue reached the screen. This same file is used
 * by Vanta (Move on Cue) and GameSpeed (Body Reaction Benchmark).
 *
 * Round flow:
 *   calibrating  still reading not taken yet (the engine is not "ready")
 *   center       waiting for the athlete to stand still in the middle
 *   wait         the random preparation period; any move is a false start
 *   cue          the wait is over and the game is drawing the cue; the cue is
 *                not visible yet, so a move here is still a false start
 *   go           the cue is on screen (present() was called); the trial runs
 *   result       the round's outcome shows for holdMs
 *   paused       pause, screen hidden or camera off; resume() recalibrates
 *   done         every round has an outcome
 *
 * Losing the body during center or wait restarts that round's wait, with no
 * outcome. Losing it after the cue is the trial's tracking_lost. Pausing after
 * the cue records the round as interrupted, because the cue was already seen;
 * pausing before it records nothing and the round runs again.
 *
 * Timing rules are in reaction-trial.ts.
 */
import {
  createReactionTrial,
  type ReactionTrial,
  type TrialDirection,
  type TrialKind,
  type TrialOutcome,
  type TrialRules,
  type TrialTrackingQuality,
} from "./reaction-trial";

export type ReactionSessionPhase =
  | "calibrating"
  | "center"
  | "wait"
  | "cue"
  | "go"
  | "result"
  | "paused"
  | "done";

export type ReactionSessionRound = { cue: TrialDirection; delayMs: number };

export type ReactionSessionFrame = {
  /** Monotonic time of this animation frame (the rAF timestamp). */
  nowMs: number;
  /** video.currentTime of the newest frame the tracker read, or null. */
  mediaTimeS: number | null;
  /** True when this animation frame ran the tracker. */
  detected: boolean;
  /** The engine has a still reading and sees the body. */
  ready: boolean;
  /** Standing in the middle: no lean, jump or squat held. */
  neutral: boolean;
  trackingQuality: TrialTrackingQuality;
  /** A move the engine confirmed on this frame, at most once per move. */
  event: { direction: TrialDirection; startedAtMs: number; confidence: number } | null;
};

export type ReactionSessionSnapshot = {
  phase: ReactionSessionPhase;
  /** Index of the round being played (equals the round count once done). */
  roundIndex: number;
  roundCount: number;
  cue: TrialDirection | null;
  outcomes: readonly TrialOutcome[];
  lastOutcome: TrialOutcome | null;
  /** True when the round in progress was interrupted and will not be replayed. */
  pausedAfterCue: boolean;
};

export type ReactionSession = {
  /** Camera is on; wait for the still reading. */
  start(): ReactionSessionSnapshot;
  frame(frame: ReactionSessionFrame): ReactionSessionSnapshot;
  /** The cue reached the screen: the first animation frame that drew it. */
  present(at: { atMs: number; mediaTimeS: number | null }): ReactionSessionSnapshot;
  pause(): ReactionSessionSnapshot;
  /** Back from pause: the caller takes a new still reading, the round restarts from the middle. */
  resume(): ReactionSessionSnapshot;
  /** Take the still reading again. Ignored once the cue is up. */
  recalibrate(): ReactionSessionSnapshot;
  snapshot(): ReactionSessionSnapshot;
};

export function createReactionSession(input: {
  kind: TrialKind;
  rounds: readonly ReactionSessionRound[];
  rules: TrialRules;
  holdMs: number;
}): ReactionSession {
  const { kind, rounds, rules, holdMs } = input;
  let phase: ReactionSessionPhase = "calibrating";
  const outcomes: TrialOutcome[] = [];
  let lastOutcome: TrialOutcome | null = null;
  let trial: ReactionTrial | null = null;
  let waitEndsMs = 0;
  let holdEndsMs = 0;
  let lastReady = false;
  let lastNeutral = false;
  let pausedAfterCue = false;

  const round = () => rounds[outcomes.length] ?? null;

  const snapshot = (): ReactionSessionSnapshot => ({
    phase,
    roundIndex: outcomes.length,
    roundCount: rounds.length,
    cue: round()?.cue ?? null,
    outcomes: [...outcomes],
    lastOutcome,
    pausedAfterCue,
  });

  const record = (outcome: TrialOutcome, nowMs: number) => {
    outcomes.push(outcome);
    lastOutcome = outcome;
    trial = null;
    holdEndsMs = nowMs + holdMs;
    phase = "result";
  };

  const trialFrame = (f: ReactionSessionFrame) => ({
    nowMs: f.nowMs,
    mediaTimeS: f.mediaTimeS,
    trackingQuality: f.trackingQuality,
    neutral: f.neutral,
    event: f.event,
  });

  return {
    start() {
      if (phase === "done") return snapshot();
      trial = null;
      phase = "calibrating";
      return snapshot();
    },
    frame(f) {
      if (f.detected) {
        lastReady = f.ready;
        lastNeutral = f.neutral;
      }
      switch (phase) {
        case "calibrating":
          if (f.ready) phase = "center";
          break;
        case "center": {
          const next = round();
          if (!next) {
            phase = "done";
            break;
          }
          if (f.detected && f.ready && f.neutral) {
            trial = createReactionTrial({ kind, cue: next.cue, rules });
            waitEndsMs = f.nowMs + next.delayMs;
            phase = "wait";
          }
          break;
        }
        case "wait": {
          if (!trial) {
            phase = "center";
            break;
          }
          if (f.detected && !f.ready) {
            // Out of view before the cue: run this round's wait again.
            trial = null;
            phase = "center";
            break;
          }
          if (f.detected) {
            const decided = trial.feed(trialFrame(f));
            if (decided) {
              record(decided, f.nowMs);
              break;
            }
          }
          if (f.nowMs >= waitEndsMs) phase = "cue";
          break;
        }
        case "cue":
        case "go": {
          if (!trial) break;
          let decided: TrialOutcome | null = null;
          if (f.detected) decided = trial.feed(trialFrame(f));
          if (!decided && phase === "go") decided = trial.tick(f.nowMs);
          if (decided) record(decided, f.nowMs);
          break;
        }
        case "result":
          if (f.nowMs >= holdEndsMs) phase = outcomes.length >= rounds.length ? "done" : "center";
          break;
        default:
          break;
      }
      return snapshot();
    },
    present(at) {
      if (phase !== "cue" || !trial) return snapshot();
      const decided = trial.present({
        atMs: at.atMs,
        mediaTimeS: at.mediaTimeS,
        neutral: lastReady && lastNeutral,
      });
      if (decided) record(decided, at.atMs);
      else phase = "go";
      return snapshot();
    },
    pause() {
      if (phase === "done" || phase === "paused") return snapshot();
      pausedAfterCue = false;
      if ((phase === "cue" || phase === "go") && trial) {
        // The cue was chosen (and may have been seen): this round does not run again.
        const decided = trial.interrupt();
        outcomes.push(decided);
        lastOutcome = decided;
        pausedAfterCue = true;
      }
      trial = null;
      phase = outcomes.length >= rounds.length ? "done" : "paused";
      return snapshot();
    },
    resume() {
      if (phase !== "paused") return snapshot();
      pausedAfterCue = false;
      phase = "calibrating";
      return snapshot();
    },
    recalibrate() {
      if (phase === "center" || phase === "wait" || phase === "calibrating") {
        trial = null;
        phase = "calibrating";
      }
      return snapshot();
    },
    snapshot,
  };
}
