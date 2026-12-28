/**
 * Body reaction trials: the timing rules shared by Vanta (Move on Cue) and
 * GameSpeed (Body Reaction Benchmark). The same file, and the same test cases
 * (fixtures/reaction-trial-v1.json), are in both repositories.
 *
 * Clock. Every time here is on the browser's monotonic clock: performance.now(),
 * which is also the clock of requestAnimationFrame timestamps and of the
 * movement engine's events. Wall-clock time (Date.now) is never used, so a
 * clock change on the phone cannot change a result.
 *
 * Cue presented. The cue counts as presented at the timestamp of the first
 * animation frame after the cue is in the page: the screen code puts the cue
 * in the page, asks for the next animation frame, and in that frame's callback
 * calls present() with the frame's timestamp and starts the cue sound. That
 * frame is the first one the browser can paint with the cue. The screen's own
 * display delay and the sound's output delay come after that time and are NOT
 * removed; they make results slower, never faster.
 *
 * Movement detected. A response is the first movement-engine event after the
 * cue. Its time is the event's startedAtMs: the read time of the camera frame
 * on which the move first crossed its threshold. The response time is
 * startedAtMs minus the cue time, rounded to the millisecond. Nothing is
 * subtracted for camera, tracker or screen delay. These are camera-estimated
 * response times, not laboratory reaction times and not a measure of
 * neurological processing speed.
 *
 * Stale frames. A camera frame read after the cue can have been delivered by
 * the camera before it. Each frame carries the video's media time
 * (video.currentTime). present() records the video's media time at the cue:
 * the newest frame the camera had delivered by then. A move whose start frame
 * has a media time at or before that came from a picture that existed before
 * the cue could be seen, so it is a false start (stale_frame). A frame
 * delivered after the cue can still have been captured a little before it, by
 * the camera's own delay, which browsers do not report; the early floor below
 * catches such a move unless that delay is longer than the floor. Nobody has
 * measured that delay on real phones for these games yet.
 *
 * Invalid frames and tracking. Frames with the body lost ("lost" tracking)
 * between the cue and the response make the trial invalid (tracking_lost).
 * Frames with "low" tracking still count, but a response event whose
 * confidence is under minConfidence makes the trial invalid (low_confidence)
 * rather than being trusted or quietly skipped.
 *
 * Frame rate. A response can only be seen on a frame the tracker read, so the
 * time is late by up to one read interval (about 33 ms at 30 reads a second,
 * 66 ms at 15). A gap between reads longer than maxFrameGapMs between the cue
 * and the response makes the trial invalid (frame_gap): the time would mostly
 * measure the phone's stall. Frame rate never changes how a valid time is
 * scored; it only decides whether the time is kept.
 *
 * Early and false starts. Moving before the cue, standing out of the middle
 * when the cue appears, or moving on a frame captured before the cue is a
 * false start. A response sooner than floorMs after the cue is early: the move
 * almost certainly began before the cue was seen. floorMs is a game rule set
 * by each app, not a physiological limit.
 */

export const REACTION_TRIAL_RULES_VERSION = "reaction-trial-v1";

export type TrialDirection = "left" | "right" | "up" | "down";
/** simple: any move answers the cue. choice: the move must match the cue's direction. */
export type TrialKind = "simple" | "choice";
export type TrialTrackingQuality = "good" | "low" | "lost";

export type TrialRules = {
  /** No response within this time of the cue is a miss. */
  windowMs: number;
  /** A response sooner than this is early (a guess). A game rule, not a physiological limit. */
  floorMs: number;
  /** A response event with less tracking confidence than this makes the trial invalid. */
  minConfidence: number;
  /** A gap between tracker reads longer than this, after the cue, makes the trial invalid. */
  maxFrameGapMs: number;
};

export type TrialFrame = {
  /** Monotonic read time of this frame (performance.now / rAF timestamp). */
  nowMs: number;
  /** video.currentTime of the camera frame that was read, in seconds; null when unknown. */
  mediaTimeS: number | null;
  trackingQuality: TrialTrackingQuality;
  /** Standing in the middle: no lean, jump or squat held. */
  neutral: boolean;
  /** A movement-engine event confirmed on this frame, if any. */
  event: TrialEvent | null;
};

export type TrialEvent = {
  direction: TrialDirection;
  /** Monotonic time of the frame on which the move began. */
  startedAtMs: number;
  /** Tracking confidence of the event, 0 to 1. */
  confidence: number;
};

export type FalseStartReason = "before_cue" | "stale_frame" | "moving_at_cue";

export type TrialOutcome =
  | { status: "valid"; responseMs: number; direction: TrialDirection }
  | { status: "false_start"; reason: FalseStartReason }
  | { status: "early"; responseMs: number; direction: TrialDirection; matched: boolean }
  | { status: "wrong_direction"; responseMs: number; direction: TrialDirection }
  | { status: "missed" }
  | { status: "tracking_lost" }
  | { status: "low_confidence"; direction: TrialDirection; matched: boolean }
  | { status: "frame_gap"; gapMs: number }
  | { status: "interrupted" };

export type TrialStatus = TrialOutcome["status"];

export const TRIAL_STATUSES: readonly TrialStatus[] = [
  "valid",
  "false_start",
  "early",
  "wrong_direction",
  "missed",
  "tracking_lost",
  "low_confidence",
  "frame_gap",
  "interrupted",
];

/** Frames kept to find the media time of an event's start frame. */
const HISTORY_FRAMES = 60;

export type ReactionTrial = {
  /** Feed every tracker read, before and after the cue. Returns the outcome once decided. */
  feed(frame: TrialFrame): TrialOutcome | null;
  /** The cue was presented at atMs (the first animation frame with the cue in the page). */
  present(at: { atMs: number; mediaTimeS: number | null; neutral: boolean }): TrialOutcome | null;
  /**
   * Call on every animation frame. Returns "missed" once the window has
   * passed, or "frame_gap" when no read has come for longer than maxFrameGapMs.
   */
  tick(nowMs: number): TrialOutcome | null;
  /** The trial was stopped (pause, screen hidden, camera off). */
  interrupt(): TrialOutcome;
  outcome(): TrialOutcome | null;
  cueAtMs(): number | null;
};

export function createReactionTrial(input: {
  kind: TrialKind;
  /** The cued direction for choice trials; ignored for simple trials. */
  cue: TrialDirection | null;
  rules: TrialRules;
}): ReactionTrial {
  const { kind, rules } = input;
  const cue = kind === "choice" ? input.cue : null;
  const history: Array<{ nowMs: number; mediaTimeS: number | null }> = [];
  let decided: TrialOutcome | null = null;
  let cueAt: number | null = null;
  let cueMediaTimeS: number | null = null;
  let lastReadMs: number | null = null;

  const decide = (outcome: TrialOutcome) => {
    decided ??= outcome;
    return decided;
  };

  const startMediaTime = (startedAtMs: number): number | null => {
    // The latest frame read at or before the move's start.
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const row = history[i]!;
      if (row.nowMs <= startedAtMs) return row.mediaTimeS;
    }
    return null;
  };

  const judgeEvent = (event: TrialEvent): TrialOutcome => {
    if (cueAt == null || event.startedAtMs < cueAt) return { status: "false_start", reason: "before_cue" };
    const startMedia = startMediaTime(event.startedAtMs);
    if (cueMediaTimeS != null && startMedia != null && startMedia <= cueMediaTimeS) {
      return { status: "false_start", reason: "stale_frame" };
    }
    const responseMs = Math.round(event.startedAtMs - cueAt);
    if (responseMs > rules.windowMs) return { status: "missed" };
    const matched = cue == null || event.direction === cue;
    if (event.confidence < rules.minConfidence) {
      return { status: "low_confidence", direction: event.direction, matched };
    }
    if (responseMs < rules.floorMs) {
      return { status: "early", responseMs, direction: event.direction, matched };
    }
    if (!matched) return { status: "wrong_direction", responseMs, direction: event.direction };
    return { status: "valid", responseMs, direction: event.direction };
  };

  return {
    feed(frame) {
      if (decided) return decided;
      history.push({ nowMs: frame.nowMs, mediaTimeS: frame.mediaTimeS });
      if (history.length > HISTORY_FRAMES) history.shift();
      if (cueAt == null) {
        lastReadMs = frame.nowMs;
        // Any move before the cue is a false start.
        return frame.event ? decide({ status: "false_start", reason: "before_cue" }) : null;
      }
      const since = lastReadMs == null ? cueAt : Math.max(lastReadMs, cueAt);
      lastReadMs = frame.nowMs;
      const gapMs = Math.round(frame.nowMs - since);
      if (gapMs > rules.maxFrameGapMs) return decide({ status: "frame_gap", gapMs });
      if (frame.event) return decide(judgeEvent(frame.event));
      if (frame.trackingQuality === "lost") return decide({ status: "tracking_lost" });
      if (frame.nowMs - cueAt > rules.windowMs) return decide({ status: "missed" });
      return null;
    },
    present(at) {
      if (decided) return decided;
      if (cueAt != null) return null;
      cueAt = at.atMs;
      cueMediaTimeS = at.mediaTimeS;
      if (!at.neutral) return decide({ status: "false_start", reason: "moving_at_cue" });
      return null;
    },
    tick(nowMs) {
      if (decided) return decided;
      if (cueAt == null) return null;
      // A camera that stops delivering reads after the cue is the phone's
      // fault, not a miss, so a stall that began inside the window wins.
      const since = lastReadMs == null ? cueAt : Math.max(lastReadMs, cueAt);
      const gapMs = Math.round(nowMs - since);
      if (gapMs > rules.maxFrameGapMs && since - cueAt <= rules.windowMs) {
        return decide({ status: "frame_gap", gapMs });
      }
      if (nowMs - cueAt > rules.windowMs) return decide({ status: "missed" });
      return null;
    },
    interrupt() {
      return decide({ status: "interrupted" });
    },
    outcome: () => decided,
    cueAtMs: () => cueAt,
  };
}

export function trialMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  return Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

/** Fewest valid trials for a median, best and consistency. */
export const MIN_VALID_TRIALS_FOR_SUMMARY = 3;

export type TrialSummary = {
  trials: number;
  valid: number;
  invalid: number;
  /** Median of valid response times, with at least MIN_VALID_TRIALS_FOR_SUMMARY valid. */
  medianMs: number | null;
  bestMs: number | null;
  /** Mean distance of valid times from their median; lower is steadier. */
  consistencyMs: number | null;
  /** Moves before the cue plus early moves. */
  falseStarts: number;
  wrongDirections: number;
  missed: number;
  lowConfidence: number;
  /** Tracking lost, camera stalls and stopped trials. */
  trackingInterruptions: number;
  /** Choice trials: share of responses after the cue in the cued direction, 0 to 100. Null for simple. */
  directionAccuracyPct: number | null;
};

export function summarizeTrials(outcomes: readonly TrialOutcome[], kind: TrialKind): TrialSummary {
  const validTimes = outcomes
    .filter((o): o is Extract<TrialOutcome, { status: "valid" }> => o.status === "valid")
    .map((o) => o.responseMs);
  const count = (status: TrialStatus) => outcomes.filter((o) => o.status === status).length;
  const enough = validTimes.length >= MIN_VALID_TRIALS_FOR_SUMMARY;
  const medianMs = enough ? trialMedian(validTimes) : null;
  const consistencyMs =
    medianMs == null
      ? null
      : Math.round(validTimes.reduce((sum, ms) => sum + Math.abs(ms - medianMs), 0) / validTimes.length);
  let responses = 0;
  let matchedResponses = 0;
  for (const o of outcomes) {
    if (o.status === "valid") {
      responses += 1;
      matchedResponses += 1;
    } else if (o.status === "wrong_direction") {
      responses += 1;
    } else if (o.status === "early" || o.status === "low_confidence") {
      responses += 1;
      if (o.matched) matchedResponses += 1;
    }
  }
  return {
    trials: outcomes.length,
    valid: validTimes.length,
    invalid: outcomes.length - validTimes.length,
    medianMs,
    bestMs: enough ? Math.min(...validTimes) : null,
    consistencyMs,
    falseStarts: count("false_start") + count("early"),
    wrongDirections: count("wrong_direction"),
    missed: count("missed"),
    lowConfidence: count("low_confidence"),
    trackingInterruptions: count("tracking_lost") + count("frame_gap") + count("interrupted"),
    directionAccuracyPct:
      kind === "choice" && responses > 0 ? Math.round((matchedResponses / responses) * 100) : null,
  };
}

const DIRECTIONS: readonly TrialDirection[] = ["left", "right", "up", "down"];

/** Checks one outcome from an untrusted report; null when malformed. */
export function sanitizeTrialOutcome(raw: unknown): TrialOutcome | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const ms = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 60_000 ? Math.round(value) : null;
  const dir = (value: unknown) =>
    typeof value === "string" && (DIRECTIONS as readonly string[]).includes(value) ? (value as TrialDirection) : null;
  switch (row.status) {
    case "valid": {
      const responseMs = ms(row.responseMs);
      const direction = dir(row.direction);
      return responseMs == null || !direction ? null : { status: "valid", responseMs, direction };
    }
    case "wrong_direction": {
      const responseMs = ms(row.responseMs);
      const direction = dir(row.direction);
      return responseMs == null || !direction ? null : { status: "wrong_direction", responseMs, direction };
    }
    case "early": {
      const responseMs = ms(row.responseMs);
      const direction = dir(row.direction);
      if (responseMs == null || !direction || typeof row.matched !== "boolean") return null;
      return { status: "early", responseMs, direction, matched: row.matched };
    }
    case "low_confidence": {
      const direction = dir(row.direction);
      if (!direction || typeof row.matched !== "boolean") return null;
      return { status: "low_confidence", direction, matched: row.matched };
    }
    case "false_start": {
      const reason = row.reason;
      if (reason !== "before_cue" && reason !== "stale_frame" && reason !== "moving_at_cue") return null;
      return { status: "false_start", reason };
    }
    case "frame_gap": {
      const gapMs = ms(row.gapMs);
      return gapMs == null ? null : { status: "frame_gap", gapMs };
    }
    case "missed":
    case "tracking_lost":
    case "interrupted":
      return { status: row.status };
    default:
      return null;
  }
}
