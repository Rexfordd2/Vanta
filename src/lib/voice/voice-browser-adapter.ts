/**
 * Browser speech adapter, LOCAL ONLY. Shared by Vanta and GameSpeed (same
 * file in both repositories).
 *
 * THIS ADAPTER IS SWITCHED OFF. While LIVE_MICROPHONE_APPROVED is false it
 * reports "unavailable / not_approved" from probe(), and start() never
 * creates a recognizer, so the microphone is never asked for. The site's
 * Permissions-Policy header (microphone=()) blocks the microphone as well.
 *
 * When approved, it uses the Web Speech API's SpeechRecognition with
 * processLocally = true, which the specification defines as "recognition
 * must be performed locally on the user's device". It refuses every path
 * that could send speech to a server:
 * - the prefixed webkitSpeechRecognition (no local-only option; Safari and
 *   older Chrome use it), so it is treated as no local recognition;
 * - a SpeechRecognition without the processLocally property;
 * - a language pack that is not installed on the device (it reports
 *   language_pack_missing and never falls back to the default, which lets
 *   the browser choose a server).
 * It never calls install() on its own; downloading a language pack would be a
 * separate tapped step.
 *
 * Audio never reaches app code: the browser's recognizer owns the
 * microphone and hands back text. No audio is recorded, kept or uploaded.
 */

import {
  LIVE_MICROPHONE_APPROVED,
  type VoiceAdapter,
  type VoiceAdapterHandlers,
  type VoiceErrorCode,
  type VoiceProbe,
} from "./voice-control";

/** The parts of SpeechRecognition this adapter uses. */
export interface LocalRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface RecognitionResultEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string; confidence: number } }>;
}

export interface LocalRecognizerConstructor {
  new (): LocalRecognizer;
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
  prototype: object;
}

export interface BrowserVoiceEnvironment {
  /** Defaults to LIVE_MICROPHONE_APPROVED. Only tests pass anything else. */
  approved?: boolean;
  isSecureContext?: boolean;
  /** Unprefixed SpeechRecognition, if the browser has one. */
  SpeechRecognition?: LocalRecognizerConstructor;
  /** Present only so the adapter can refuse it explicitly. */
  webkitSpeechRecognition?: unknown;
  /** document.permissionsPolicy ?? document.featurePolicy */
  permissionsPolicy?: { allowsFeature: (feature: string) => boolean } | null;
  permissions?: { query: (descriptor: { name: string }) => Promise<{ state: string }> } | null;
  now?: () => number;
}

export const VOICE_LANGUAGE = "en-US";

function readEnvironment(env: BrowserVoiceEnvironment): Required<Omit<BrowserVoiceEnvironment, "webkitSpeechRecognition" | "SpeechRecognition">> &
  Pick<BrowserVoiceEnvironment, "webkitSpeechRecognition" | "SpeechRecognition"> {
  const g = (typeof globalThis !== "undefined" ? globalThis : {}) as Record<string, unknown>;
  const doc = g.document as { permissionsPolicy?: unknown; featurePolicy?: unknown } | undefined;
  const nav = g.navigator as { permissions?: BrowserVoiceEnvironment["permissions"] } | undefined;
  return {
    approved: env.approved ?? LIVE_MICROPHONE_APPROVED,
    isSecureContext: env.isSecureContext ?? Boolean(g.isSecureContext),
    SpeechRecognition: "SpeechRecognition" in env ? env.SpeechRecognition : (g.SpeechRecognition as LocalRecognizerConstructor | undefined),
    webkitSpeechRecognition: "webkitSpeechRecognition" in env ? env.webkitSpeechRecognition : g.webkitSpeechRecognition,
    permissionsPolicy:
      "permissionsPolicy" in env
        ? env.permissionsPolicy ?? null
        : (((doc?.permissionsPolicy ?? doc?.featurePolicy ?? null) as BrowserVoiceEnvironment["permissionsPolicy"]) ?? null),
    permissions: "permissions" in env ? env.permissions ?? null : nav?.permissions ?? null,
    now: env.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now())),
  };
}

const ERROR_CODES: VoiceErrorCode[] = [
  "not-allowed",
  "service-not-allowed",
  "audio-capture",
  "network",
  "no-speech",
  "aborted",
  "language-not-supported",
  "bad-grammar",
  "phrases-not-supported",
];

export function toVoiceErrorCode(error: string): VoiceErrorCode {
  return (ERROR_CODES as string[]).includes(error) ? (error as VoiceErrorCode) : "other";
}

export function createLocalSpeechAdapter(env: BrowserVoiceEnvironment = {}): VoiceAdapter {
  let recognizer: LocalRecognizer | null = null;
  let localConfirmed = false;

  const probe = async (): Promise<VoiceProbe> => {
    const e = readEnvironment(env);
    localConfirmed = false;
    if (!e.approved) return { status: "unavailable", reason: "not_approved" };
    if (!e.isSecureContext) return { status: "unsupported", reason: "insecure_context" };
    const Ctor = e.SpeechRecognition;
    if (!Ctor) {
      return { status: "unsupported", reason: e.webkitSpeechRecognition ? "no_local_recognition" : "no_recognition" };
    }
    if (!("processLocally" in Ctor.prototype) || typeof Ctor.available !== "function") {
      return { status: "unsupported", reason: "no_local_recognition" };
    }
    if (e.permissionsPolicy && !e.permissionsPolicy.allowsFeature("microphone")) {
      return { status: "unavailable", reason: "blocked_by_policy" };
    }
    let availability: string;
    try {
      availability = await Ctor.available({ langs: [VOICE_LANGUAGE], processLocally: true });
    } catch {
      return { status: "unavailable", reason: "no_local_recognition" };
    }
    if (availability === "downloadable" || availability === "downloading") {
      return { status: "unavailable", reason: "language_pack_missing" };
    }
    if (availability !== "available") return { status: "unsupported", reason: "no_local_recognition" };
    localConfirmed = true;
    if (e.permissions) {
      try {
        const result = await e.permissions.query({ name: "microphone" });
        if (result.state === "denied") return { status: "permission_denied", reason: "permission_blocked" };
        if (result.state === "granted") return { status: "ready", reason: null };
      } catch {
        // Some browsers cannot query the microphone permission; ask on start.
      }
    }
    return { status: "permission_required", reason: "permission_prompt" };
  };

  const start = (handlers: VoiceAdapterHandlers) => {
    const e = readEnvironment(env);
    // Hard stops, checked again at start in case probe() was skipped.
    if (!e.approved || !localConfirmed || !e.SpeechRecognition) {
      handlers.onError("service-not-allowed");
      handlers.onEnd();
      return;
    }
    const r = new e.SpeechRecognition();
    if (!("processLocally" in r)) {
      handlers.onError("service-not-allowed");
      handlers.onEnd();
      return;
    }
    r.processLocally = true;
    r.lang = VOICE_LANGUAGE;
    r.continuous = true;
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onstart = () => handlers.onListening();
    r.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const alt = result?.[0];
        if (!alt) continue;
        handlers.onTranscript({
          text: alt.transcript,
          isFinal: result.isFinal,
          confidence: Number.isFinite(alt.confidence) ? alt.confidence : null,
          atMs: e.now(),
        });
      }
    };
    r.onerror = (event) => handlers.onError(toVoiceErrorCode(event.error));
    r.onend = () => {
      recognizer = null;
      handlers.onEnd();
    };
    recognizer = r;
    r.start();
  };

  return {
    kind: "browser_local",
    probe,
    start,
    stop: () => recognizer?.stop(),
    abort: () => recognizer?.abort(),
  };
}
