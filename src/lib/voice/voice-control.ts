/**
 * Voice commands: the rules shared by Vanta and GameSpeed. The same file, and
 * the same test cases (fixtures/voice-commands-v1.json), are in both
 * repositories.
 *
 * LIVE MICROPHONE IS OFF. Nothing in this file touches a microphone. It turns
 * short spoken phrases (already turned into text by an adapter) into app
 * commands, with the safeguards below. The only adapter that can listen to a
 * real microphone is in voice-browser-adapter, and it refuses to start while
 * LIVE_MICROPHONE_APPROVED is false. Tests and the preview voice lab use the
 * mock adapter in this file, which takes typed or scripted phrases.
 *
 * Safeguards, all enforced here and covered by the shared tests:
 * - Listening starts only from a real tap or key press (explicit activation).
 *   There is no wake word and no automatic restart after an interruption.
 * - Only final results count. Interim (still changing) guesses are ignored.
 * - A phrase must be one of the listed command phrases, as the whole
 *   utterance, and at most MAX_COMMAND_WORDS words. Conversation is ignored.
 * - A result with a low confidence score is ignored (a score of 0 or none
 *   means the browser gave no score and is not counted against it).
 * - A command that the current screen does not allow is ignored.
 * - The same command heard again within the duplicate window is ignored.
 * - A different command heard within the conflict window of the last one is
 *   ignored, so "stop... start" said in one breath does nothing surprising.
 * - Anything heard while the app itself is speaking or playing a cue, and for
 *   a short tail after, is ignored, so the app cannot trigger itself.
 * - A command that would throw away a recording or end a scored session waits
 *   for a tap on Confirm. Voice can never confirm it.
 * - Saving, submitting and grading are never voice commands.
 * - Listening stops after the idle limit, when the page is hidden, and on
 *   dispose().
 *
 * Every voice command has the same tap button (the non-voice alternative),
 * which goes through the same dispatch, so a screen works with voice off.
 */

export const VOICE_CONTROL_VERSION = "voice-control-v1";

/**
 * Code-level approval for live microphone use. It changes only in a reviewed
 * pull request after the owner's written approval. While it is false, the
 * browser adapter never creates a speech recognizer and never asks for the
 * microphone, whatever the feature switches say.
 */
export const LIVE_MICROPHONE_APPROVED: boolean = false;

export type VoiceStatus =
  | "unsupported"
  | "unavailable"
  | "permission_required"
  | "permission_denied"
  | "ready"
  | "listening"
  | "interrupted"
  | "stopped"
  | "error";

export type VoiceReason =
  | "not_approved"
  | "switched_off"
  | "age_restricted"
  | "insecure_context"
  | "blocked_by_policy"
  | "no_recognition"
  | "no_local_recognition"
  | "language_pack_missing"
  | "permission_prompt"
  | "permission_blocked"
  | "audio_capture_failed"
  | "network_required"
  | "page_hidden"
  | "ended_by_browser"
  | "idle_timeout"
  | "user_stopped"
  | "disposed"
  | "unknown_error";

export const VOICE_STATUS_COPY: Record<VoiceStatus, string> = {
  unsupported: "Voice commands don't work in this browser. Use the buttons.",
  unavailable: "Voice commands aren't available right now. Use the buttons.",
  permission_required: "Voice commands need the microphone. Tap Turn on voice to be asked.",
  permission_denied: "The microphone is blocked for this site. Use the buttons, or allow it in your browser settings.",
  ready: "Voice commands are ready. Tap Turn on voice to start listening.",
  listening: "Listening for commands.",
  interrupted: "Listening stopped. Tap Turn on voice to listen again.",
  stopped: "Voice is off.",
  error: "Voice commands hit a problem. Use the buttons.",
};

export const VOICE_COMMANDS = [
  "start",
  "stop",
  "pause",
  "resume",
  "repeat",
  "next",
  "recalibrate",
  "cancel",
] as const;

export type VoiceCommand = (typeof VOICE_COMMANDS)[number];

/** The whole utterance must be one of these, after normalizing. */
export const VOICE_COMMAND_PHRASES: Record<VoiceCommand, readonly string[]> = {
  start: ["start"],
  stop: ["stop"],
  pause: ["pause"],
  resume: ["resume", "continue"],
  repeat: ["repeat", "say again"],
  next: ["next"],
  recalibrate: ["recalibrate", "calibrate"],
  cancel: ["cancel"],
};

export const VOICE_COMMAND_LABELS: Record<VoiceCommand, string> = {
  start: "Start",
  stop: "Stop",
  pause: "Pause",
  resume: "Resume",
  repeat: "Repeat",
  next: "Next",
  recalibrate: "Recalibrate",
  cancel: "Cancel",
};

/**
 * How a screen handles a command it allows.
 * - immediate: runs at once.
 * - countdown: the screen runs it after its own visible countdown, which a
 *   tap or "stop" / "cancel" can end (used for starting a recording).
 * - confirm_by_tap: shows a Confirm button; only a tap runs it.
 */
export type CommandHandling = "immediate" | "countdown" | "confirm_by_tap";

export type CommandPolicy = Partial<Record<VoiceCommand, CommandHandling>>;

export interface VoiceTimingRules {
  maxCommandWords: number;
  minConfidence: number;
  duplicateWindowMs: number;
  conflictWindowMs: number;
  playbackTailMs: number;
  idleLimitMs: number;
  confirmWindowMs: number;
}

export const VOICE_TIMING: VoiceTimingRules = {
  maxCommandWords: 3,
  minConfidence: 0.6,
  duplicateWindowMs: 1500,
  conflictWindowMs: 700,
  playbackTailMs: 400,
  idleLimitMs: 60_000,
  confirmWindowMs: 6000,
};

export interface VoiceTranscript {
  text: string;
  isFinal: boolean;
  /** 0..1, or null when the browser gives no score. 0 is read as no score. */
  confidence: number | null;
  /** performance.now() time the result arrived. */
  atMs: number;
}

export type IgnoreReason =
  | "empty"
  | "not_final"
  | "low_confidence"
  | "too_long"
  | "no_match"
  | "not_listening"
  | "not_allowed_now"
  | "duplicate"
  | "conflict"
  | "app_audio_playing";

export type MatchResult =
  | { kind: "command"; command: VoiceCommand }
  | { kind: "ignored"; reason: Extract<IgnoreReason, "empty" | "not_final" | "low_confidence" | "too_long" | "no_match"> };

export function normalizeUtterance(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PHRASE_TO_COMMAND: ReadonlyMap<string, VoiceCommand> = new Map(
  VOICE_COMMANDS.flatMap((command) =>
    VOICE_COMMAND_PHRASES[command].map((phrase) => [normalizeUtterance(phrase), command] as const),
  ),
);

export function matchVoiceCommand(
  transcript: Pick<VoiceTranscript, "text" | "isFinal" | "confidence">,
  rules: Pick<VoiceTimingRules, "maxCommandWords" | "minConfidence"> = VOICE_TIMING,
): MatchResult {
  const text = normalizeUtterance(transcript.text);
  if (!text) return { kind: "ignored", reason: "empty" };
  if (!transcript.isFinal) return { kind: "ignored", reason: "not_final" };
  const confidence = transcript.confidence;
  if (confidence != null && confidence > 0 && confidence < rules.minConfidence) {
    return { kind: "ignored", reason: "low_confidence" };
  }
  if (text.split(" ").length > rules.maxCommandWords) return { kind: "ignored", reason: "too_long" };
  const command = PHRASE_TO_COMMAND.get(text);
  if (!command) return { kind: "ignored", reason: "no_match" };
  return { kind: "command", command };
}

/** Browser speech error codes (Web Speech API), plus "other". */
export type VoiceErrorCode =
  | "not-allowed"
  | "service-not-allowed"
  | "audio-capture"
  | "network"
  | "no-speech"
  | "aborted"
  | "language-not-supported"
  | "bad-grammar"
  | "phrases-not-supported"
  | "other";

export interface VoiceProbe {
  status: Extract<VoiceStatus, "unsupported" | "unavailable" | "permission_required" | "permission_denied" | "ready">;
  reason: VoiceReason | null;
}

export interface VoiceAdapterHandlers {
  onListening: () => void;
  onTranscript: (transcript: VoiceTranscript) => void;
  onError: (code: VoiceErrorCode) => void;
  onEnd: () => void;
}

export interface VoiceAdapter {
  readonly kind: "browser_local" | "mock";
  probe: () => Promise<VoiceProbe>;
  /** Must only be called from the handler of a real tap or key press. */
  start: (handlers: VoiceAdapterHandlers) => void;
  stop: () => void;
  abort: () => void;
}

export type VoiceIntentSource = "voice" | "tap";

export interface VoiceIntent {
  command: VoiceCommand;
  source: VoiceIntentSource;
  handling: CommandHandling;
  atMs: number;
}

export interface VoiceHeard {
  text: string;
  atMs: number;
  outcome: { kind: "command"; command: VoiceCommand } | { kind: "ignored"; reason: IgnoreReason };
}

export interface PendingConfirmation {
  command: VoiceCommand;
  source: VoiceIntentSource;
  requestedAtMs: number;
  expiresAtMs: number;
}

export interface VoiceControllerState {
  status: VoiceStatus;
  reason: VoiceReason | null;
  policy: CommandPolicy;
  pending: PendingConfirmation | null;
  /** Last few things heard (text only, in memory, never saved or sent). */
  heard: VoiceHeard[];
  /** Counts only, for the preview report. */
  counts: { accepted: number; ignored: number; confirmed: number; expired: number; interruptions: number };
}

export interface UserActivation {
  /** event.isTrusted from the click or key event that asked for voice. */
  isTrusted: boolean;
}

export interface VoiceControllerOptions {
  adapter: VoiceAdapter;
  policy?: CommandPolicy;
  timing?: Partial<VoiceTimingRules>;
  now?: () => number;
  /** Switched-off and age checks done by the screen; reported as unavailable. */
  blockedReason?: Extract<VoiceReason, "switched_off" | "age_restricted"> | null;
}

export interface VoiceController {
  probe: () => Promise<VoiceControllerState>;
  activate: (activation: UserActivation) => boolean;
  deactivate: () => void;
  setPolicy: (policy: CommandPolicy) => void;
  setAppAudio: (playing: boolean) => void;
  pageHidden: () => void;
  tap: (command: VoiceCommand) => boolean;
  confirm: (activation: UserActivation) => boolean;
  dismissConfirmation: () => void;
  tick: () => void;
  onIntent: (listener: (intent: VoiceIntent) => void) => () => void;
  /**
   * Final phrases heard while listening, outside the app's own audio, with an
   * acceptable score, whether or not they are commands. For answer games
   * (GameSpeed Call It), which judge words such as "left" themselves.
   */
  onPhrase: (listener: (phrase: { text: string; atMs: number }) => void) => () => void;
  onChange: (listener: (state: VoiceControllerState) => void) => () => void;
  state: () => VoiceControllerState;
  dispose: () => void;
}

const HEARD_LIMIT = 5;

export function createVoiceController(options: VoiceControllerOptions): VoiceController {
  const timing: VoiceTimingRules = { ...VOICE_TIMING, ...options.timing };
  const now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const adapter = options.adapter;
  const intentListeners = new Set<(intent: VoiceIntent) => void>();
  const changeListeners = new Set<(state: VoiceControllerState) => void>();
  const phraseListeners = new Set<(phrase: { text: string; atMs: number }) => void>();

  let status: VoiceStatus = "stopped";
  let reason: VoiceReason | null = null;
  let policy: CommandPolicy = { ...(options.policy ?? {}) };
  let pending: PendingConfirmation | null = null;
  let heard: VoiceHeard[] = [];
  const counts = { accepted: 0, ignored: 0, confirmed: 0, expired: 0, interruptions: 0 };
  let probed: VoiceProbe | null = null;
  let session = 0;
  let stopRequested = false;
  let starting = false;
  let lastActivityMs = 0;
  let lastVoiceCommand: { command: VoiceCommand; atMs: number } | null = null;
  let appAudioPlaying = false;
  let appAudioEndedAtMs = -Infinity;
  let disposed = false;

  const snapshot = (): VoiceControllerState => ({
    status,
    reason,
    policy: { ...policy },
    pending: pending ? { ...pending } : null,
    heard: heard.map((h) => ({ ...h, outcome: { ...h.outcome } }) as VoiceHeard),
    counts: { ...counts },
  });

  const emitChange = () => {
    const s = snapshot();
    changeListeners.forEach((l) => l(s));
  };

  const setStatus = (next: VoiceStatus, nextReason: VoiceReason | null) => {
    status = next;
    reason = nextReason;
  };

  const record = (text: string, atMs: number, outcome: VoiceHeard["outcome"]) => {
    heard = [{ text, atMs, outcome }, ...heard].slice(0, HEARD_LIMIT);
    if (outcome.kind === "ignored") counts.ignored += 1;
  };

  const emitIntent = (intent: VoiceIntent) => {
    intentListeners.forEach((l) => l(intent));
  };

  const dispatch = (command: VoiceCommand, source: VoiceIntentSource, atMs: number): boolean => {
    const handling = policy[command];
    if (!handling) return false;
    if (handling === "confirm_by_tap") {
      pending = { command, source, requestedAtMs: atMs, expiresAtMs: atMs + timing.confirmWindowMs };
      return true;
    }
    if (pending && (command === "cancel" || command === "stop")) pending = null;
    counts.accepted += 1;
    emitIntent({ command, source, handling, atMs });
    return true;
  };

  const handleTranscript = (sessionId: number, transcript: VoiceTranscript) => {
    if (disposed || sessionId !== session) return;
    const atMs = transcript.atMs;
    if (status !== "listening") {
      record(transcript.text, atMs, { kind: "ignored", reason: "not_listening" });
      emitChange();
      return;
    }
    lastActivityMs = atMs;
    if (appAudioPlaying || atMs - appAudioEndedAtMs < timing.playbackTailMs) {
      record(transcript.text, atMs, { kind: "ignored", reason: "app_audio_playing" });
      emitChange();
      return;
    }
    const confidence = transcript.confidence;
    const scoreOk = confidence == null || confidence <= 0 || confidence >= timing.minConfidence;
    const phrase = normalizeUtterance(transcript.text);
    if (transcript.isFinal && scoreOk && phrase) phraseListeners.forEach((l) => l({ text: phrase, atMs }));
    if (disposed || sessionId !== session) return;
    const match = matchVoiceCommand(transcript, timing);
    if (match.kind === "ignored") {
      // Interim guesses are noise, not mistakes; keep them out of the heard list.
      if (match.reason !== "not_final") record(transcript.text, atMs, match);
      emitChange();
      return;
    }
    const command = match.command;
    if (!policy[command]) {
      record(transcript.text, atMs, { kind: "ignored", reason: "not_allowed_now" });
      emitChange();
      return;
    }
    if (lastVoiceCommand) {
      const gap = atMs - lastVoiceCommand.atMs;
      if (lastVoiceCommand.command === command && gap < timing.duplicateWindowMs) {
        record(transcript.text, atMs, { kind: "ignored", reason: "duplicate" });
        emitChange();
        return;
      }
      if (lastVoiceCommand.command !== command && gap < timing.conflictWindowMs) {
        record(transcript.text, atMs, { kind: "ignored", reason: "conflict" });
        emitChange();
        return;
      }
    }
    lastVoiceCommand = { command, atMs };
    record(transcript.text, atMs, { kind: "command", command });
    dispatch(command, "voice", atMs);
    emitChange();
  };

  const handleError = (sessionId: number, code: VoiceErrorCode) => {
    if (disposed || sessionId !== session) return;
    if (code !== "no-speech" && code !== "aborted") starting = false;
    switch (code) {
      case "not-allowed":
        setStatus("permission_denied", "permission_blocked");
        break;
      case "service-not-allowed":
      case "language-not-supported":
        setStatus("unavailable", "language_pack_missing");
        break;
      case "audio-capture":
        setStatus("error", "audio_capture_failed");
        break;
      case "network":
        // Local-only recognition should never need the network. Treat as a stop.
        setStatus("error", "network_required");
        break;
      case "no-speech":
      case "aborted":
        return; // onEnd follows and decides.
      default:
        setStatus("error", "unknown_error");
    }
    session += 1; // results from this session no longer count
    adapter.abort();
    emitChange();
  };

  const handleEnd = (sessionId: number) => {
    if (disposed || sessionId !== session) return;
    if (starting) {
      // Ended before it ever listened (for example the prompt was dismissed).
      starting = false;
      session += 1;
      setStatus("interrupted", "ended_by_browser");
      counts.interruptions += 1;
      emitChange();
      return;
    }
    if (status !== "listening") return;
    if (stopRequested) {
      setStatus("stopped", reason ?? "user_stopped");
    } else {
      counts.interruptions += 1;
      setStatus("interrupted", "ended_by_browser");
    }
    session += 1;
    emitChange();
  };

  const stopListening = (nextStatus: VoiceStatus, nextReason: VoiceReason, abort: boolean) => {
    if (starting) {
      // Asked to stop before the browser said it was listening.
      starting = false;
      stopRequested = true;
      session += 1;
      adapter.abort();
      setStatus(nextStatus, nextReason);
      return;
    }
    if (status !== "listening") return;
    stopRequested = true;
    session += 1;
    setStatus(nextStatus, nextReason);
    if (nextStatus === "interrupted") counts.interruptions += 1;
    if (abort) adapter.abort();
    else adapter.stop();
  };

  const controller: VoiceController = {
    probe: async () => {
      if (disposed) return snapshot();
      if (options.blockedReason) {
        setStatus("unavailable", options.blockedReason);
        probed = { status: "unavailable", reason: options.blockedReason };
        emitChange();
        return snapshot();
      }
      probed = await adapter.probe();
      if (disposed) return snapshot();
      if (status !== "listening") setStatus(probed.status, probed.reason);
      emitChange();
      return snapshot();
    },

    activate: (activation) => {
      if (disposed) return false;
      if (!activation.isTrusted) return false;
      if (status === "listening" || starting) return true;
      if (!probed || options.blockedReason) return false;
      const startable: VoiceStatus[] = ["ready", "permission_required", "interrupted", "stopped"];
      if (!startable.includes(status)) return false;
      if (probed.status !== "ready" && probed.status !== "permission_required") return false;
      session += 1;
      const sessionId = session;
      stopRequested = false;
      starting = true;
      lastVoiceCommand = null;
      lastActivityMs = now();
      adapter.start({
        onListening: () => {
          if (disposed || sessionId !== session) return;
          starting = false;
          setStatus("listening", null);
          lastActivityMs = now();
          emitChange();
        },
        onTranscript: (t) => handleTranscript(sessionId, t),
        onError: (code) => handleError(sessionId, code),
        onEnd: () => handleEnd(sessionId),
      });
      return true;
    },

    deactivate: () => {
      if (disposed) return;
      stopListening("stopped", "user_stopped", false);
      emitChange();
    },

    setPolicy: (next) => {
      if (disposed) return;
      policy = { ...next };
      if (pending && !policy[pending.command]) pending = null;
      emitChange();
    },

    setAppAudio: (playing) => {
      if (disposed) return;
      if (appAudioPlaying && !playing) appAudioEndedAtMs = now();
      appAudioPlaying = playing;
    },

    pageHidden: () => {
      if (disposed) return;
      stopListening("interrupted", "page_hidden", true);
      if (pending) pending = null;
      emitChange();
    },

    tap: (command) => {
      if (disposed) return false;
      const ok = dispatch(command, "tap", now());
      emitChange();
      return ok;
    },

    confirm: (activation) => {
      if (disposed || !activation.isTrusted || !pending) return false;
      const atMs = now();
      if (atMs > pending.expiresAtMs || !policy[pending.command]) {
        pending = null;
        counts.expired += 1;
        emitChange();
        return false;
      }
      const { command, source } = pending;
      pending = null;
      counts.confirmed += 1;
      counts.accepted += 1;
      emitIntent({ command, source, handling: "confirm_by_tap", atMs });
      emitChange();
      return true;
    },

    dismissConfirmation: () => {
      if (disposed || !pending) return;
      pending = null;
      emitChange();
    },

    tick: () => {
      if (disposed) return;
      const atMs = now();
      let changed = false;
      if (pending && atMs > pending.expiresAtMs) {
        pending = null;
        counts.expired += 1;
        changed = true;
      }
      if (status === "listening" && atMs - lastActivityMs > timing.idleLimitMs) {
        stopListening("stopped", "idle_timeout", false);
        changed = true;
      }
      if (changed) emitChange();
    },

    onIntent: (listener) => {
      intentListeners.add(listener);
      return () => intentListeners.delete(listener);
    },

    onPhrase: (listener) => {
      phraseListeners.add(listener);
      return () => phraseListeners.delete(listener);
    },

    onChange: (listener) => {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },

    state: snapshot,

    dispose: () => {
      if (disposed) return;
      if (status === "listening" || starting) {
        starting = false;
        stopRequested = true;
        adapter.abort();
      }
      session += 1;
      setStatus("stopped", "disposed");
      pending = null;
      heard = [];
      emitChange();
      disposed = true;
      intentListeners.clear();
      phraseListeners.clear();
      changeListeners.clear();
    },
  };

  return controller;
}

/**
 * Mock adapter for tests and the preview voice lab. It never touches a
 * microphone: phrases come from say(). It records every call so tests can
 * check that nothing listens without a tap.
 */
export interface MockVoiceAdapter extends VoiceAdapter {
  readonly calls: { probe: number; start: number; stop: number; abort: number };
  readonly listening: boolean;
  setProbe: (probe: VoiceProbe) => void;
  say: (text: string, opts?: { isFinal?: boolean; confidence?: number | null; atMs?: number }) => void;
  fail: (code: VoiceErrorCode) => void;
  endByBrowser: () => void;
}

export function createMockVoiceAdapter(options: {
  probe?: VoiceProbe;
  now?: () => number;
  /** When false, onListening is not called at start (for slow-start tests). */
  autoListen?: boolean;
} = {}): MockVoiceAdapter {
  let probe: VoiceProbe = options.probe ?? { status: "ready", reason: null };
  const now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const calls = { probe: 0, start: 0, stop: 0, abort: 0 };
  let handlers: VoiceAdapterHandlers | null = null;
  let listening = false;

  const finish = () => {
    if (!handlers) return;
    const h = handlers;
    handlers = null;
    listening = false;
    h.onEnd();
  };

  return {
    kind: "mock",
    calls,
    get listening() {
      return listening;
    },
    setProbe: (next) => {
      probe = next;
    },
    probe: async () => {
      calls.probe += 1;
      return probe;
    },
    start: (h) => {
      calls.start += 1;
      handlers = h;
      if (probe.status === "permission_denied") {
        h.onError("not-allowed");
        finish();
        return;
      }
      listening = true;
      if (options.autoListen !== false) h.onListening();
    },
    stop: () => {
      calls.stop += 1;
      finish();
    },
    abort: () => {
      calls.abort += 1;
      finish();
    },
    say: (text, opts = {}) => {
      if (!handlers || !listening) return;
      handlers.onTranscript({
        text,
        isFinal: opts.isFinal ?? true,
        confidence: opts.confidence === undefined ? 0.9 : opts.confidence,
        atMs: opts.atMs ?? now(),
      });
    },
    fail: (code) => {
      if (!handlers) return;
      handlers.onError(code);
    },
    endByBrowser: () => finish(),
  };
}
