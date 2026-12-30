import { describe, expect, it, vi } from "vitest";
import {
  VOICE_LANGUAGE,
  createLocalSpeechAdapter,
  toVoiceErrorCode,
  type BrowserVoiceEnvironment,
  type LocalRecognizer,
  type LocalRecognizerConstructor,
} from "../lib/voice/voice-browser-adapter";
import type { VoiceAdapterHandlers } from "../lib/voice/voice-control";

// Shared test cases: the same file is in Vanta and GameSpeed; only the import path differs.
// Everything here uses a fake recognizer. No real microphone or speech service is touched.

function fakeRecognizer(options: { withProcessLocally?: boolean; availability?: string } = {}) {
  const instances: FakeRecognizer[] = [];
  const available = vi.fn(async () => options.availability ?? "available");
  const install = vi.fn(async () => true);
  class FakeRecognizer implements LocalRecognizer {
    lang = "";
    continuous = false;
    interimResults = true;
    maxAlternatives = 5;
    onstart: (() => void) | null = null;
    onresult: LocalRecognizer["onresult"] = null;
    onerror: LocalRecognizer["onerror"] = null;
    onend: (() => void) | null = null;
    start = vi.fn(() => this.onstart?.());
    stop = vi.fn(() => this.onend?.());
    abort = vi.fn(() => this.onend?.());
    constructor() {
      instances.push(this);
    }
  }
  if (options.withProcessLocally !== false) {
    Object.defineProperty(FakeRecognizer.prototype, "processLocally", { value: false, writable: true, enumerable: true });
  }
  const Ctor = FakeRecognizer as unknown as LocalRecognizerConstructor & { install: typeof install };
  Ctor.available = available;
  Ctor.install = install;
  return { Ctor, instances, available, install };
}

const handlers = (): VoiceAdapterHandlers & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    onListening: () => calls.push("listening"),
    onTranscript: (t) => calls.push(`heard:${t.text}:${t.isFinal}:${String(t.confidence)}`),
    onError: (c) => calls.push(`error:${c}`),
    onEnd: () => calls.push("end"),
  };
};

const base = (extra: BrowserVoiceEnvironment): BrowserVoiceEnvironment => ({
  isSecureContext: true,
  permissionsPolicy: { allowsFeature: () => true },
  permissions: { query: async () => ({ state: "granted" }) },
  webkitSpeechRecognition: undefined,
  now: () => 5,
  ...extra,
});

describe("local-only browser speech adapter", () => {
  it("is off by default: reports not approved and never creates a recognizer", async () => {
    const fake = fakeRecognizer();
    const adapter = createLocalSpeechAdapter(base({ SpeechRecognition: fake.Ctor }));
    expect(await adapter.probe()).toEqual({ status: "unavailable", reason: "not_approved" });
    const h = handlers();
    adapter.start(h);
    expect(fake.instances).toHaveLength(0);
    expect(fake.available).not.toHaveBeenCalled();
    expect(h.calls).toEqual(["error:service-not-allowed", "end"]);
  });

  it("refuses the prefixed recognizer, which has no local-only option", async () => {
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: undefined, webkitSpeechRecognition: function () {} }));
    expect(await adapter.probe()).toEqual({ status: "unsupported", reason: "no_local_recognition" });
  });

  it("reports no recognition at all when the browser has none", async () => {
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: undefined }));
    expect(await adapter.probe()).toEqual({ status: "unsupported", reason: "no_recognition" });
  });

  it("refuses a recognizer without processLocally", async () => {
    const fake = fakeRecognizer({ withProcessLocally: false });
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: fake.Ctor }));
    expect(await adapter.probe()).toEqual({ status: "unsupported", reason: "no_local_recognition" });
  });

  it("needs a secure page", async () => {
    const fake = fakeRecognizer();
    const adapter = createLocalSpeechAdapter(base({ approved: true, isSecureContext: false, SpeechRecognition: fake.Ctor }));
    expect(await adapter.probe()).toEqual({ status: "unsupported", reason: "insecure_context" });
  });

  it("respects the site's microphone Permissions-Policy", async () => {
    const fake = fakeRecognizer();
    const allowsFeature = vi.fn((feature: string) => feature !== "microphone");
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: fake.Ctor, permissionsPolicy: { allowsFeature } }));
    expect(await adapter.probe()).toEqual({ status: "unavailable", reason: "blocked_by_policy" });
    expect(allowsFeature).toHaveBeenCalledWith("microphone");
    expect(fake.available).not.toHaveBeenCalled();
  });

  it.each(["downloadable", "downloading"])("reports a missing language pack (%s) and never installs it", async (availability) => {
    const fake = fakeRecognizer({ availability });
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: fake.Ctor }));
    expect(await adapter.probe()).toEqual({ status: "unavailable", reason: "language_pack_missing" });
    expect(fake.available).toHaveBeenCalledWith({ langs: [VOICE_LANGUAGE], processLocally: true });
    expect(fake.install).not.toHaveBeenCalled();
    const h = handlers();
    adapter.start(h);
    expect(fake.instances).toHaveLength(0);
  });

  it("reports no local recognition when the device has none for the language", async () => {
    const fake = fakeRecognizer({ availability: "unavailable" });
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: fake.Ctor }));
    expect(await adapter.probe()).toEqual({ status: "unsupported", reason: "no_local_recognition" });
  });

  it.each([
    ["granted", { status: "ready", reason: null }],
    ["prompt", { status: "permission_required", reason: "permission_prompt" }],
    ["denied", { status: "permission_denied", reason: "permission_blocked" }],
  ])("maps the microphone permission %s", async (state, expected) => {
    const fake = fakeRecognizer();
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: fake.Ctor, permissions: { query: async () => ({ state }) } }));
    expect(await adapter.probe()).toEqual(expected);
  });

  it("starts only after probe, forces on-device processing and reports final text", async () => {
    const fake = fakeRecognizer();
    const adapter = createLocalSpeechAdapter(base({ approved: true, SpeechRecognition: fake.Ctor }));
    const early = handlers();
    adapter.start(early);
    expect(fake.instances).toHaveLength(0);
    await adapter.probe();
    const h = handlers();
    adapter.start(h);
    const r = fake.instances[0] as LocalRecognizer;
    expect(r.processLocally).toBe(true);
    expect(r.interimResults).toBe(false);
    expect(r.lang).toBe(VOICE_LANGUAGE);
    r.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "pause", confidence: 0.8 } }] });
    r.onerror?.({ error: "audio-capture" });
    adapter.abort();
    expect(h.calls).toEqual(["listening", "heard:pause:true:0.8", "error:audio-capture", "end"]);
  });

  it("maps unknown browser errors to other", () => {
    expect(toVoiceErrorCode("not-allowed")).toBe("not-allowed");
    expect(toVoiceErrorCode("something-new")).toBe("other");
  });
});
