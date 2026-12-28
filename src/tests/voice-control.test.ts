import { describe, expect, it, vi } from "vitest";
import fixture from "./fixtures/voice-commands-v1.json";
import {
  LIVE_MICROPHONE_APPROVED,
  VOICE_CONTROL_VERSION,
  VOICE_TIMING,
  createMockVoiceAdapter,
  createVoiceController,
  matchVoiceCommand,
  type CommandPolicy,
  type VoiceIntent,
  type VoiceProbe,
} from "../lib/voice/voice-control";

// Shared test cases: the same file is in Vanta and GameSpeed; only the import path differs.

const TAP = { isTrusted: true };
const SCRIPTED = { isTrusted: false };

function setup(options: { probe?: VoiceProbe; policy?: CommandPolicy; autoListen?: boolean } = {}) {
  let t = 1000;
  const now = () => t;
  const advance = (ms: number) => {
    t += ms;
  };
  const adapter = createMockVoiceAdapter({ probe: options.probe, now, autoListen: options.autoListen });
  const controller = createVoiceController({
    adapter,
    now,
    policy: options.policy ?? { start: "immediate", stop: "immediate", pause: "immediate", resume: "immediate", cancel: "confirm_by_tap" },
  });
  const intents: VoiceIntent[] = [];
  controller.onIntent((i) => intents.push(i));
  return { adapter, controller, intents, advance, now };
}

async function listening(options: Parameters<typeof setup>[0] = {}) {
  const s = setup(options);
  await s.controller.probe();
  expect(s.controller.activate(TAP)).toBe(true);
  expect(s.controller.state().status).toBe("listening");
  return s;
}

describe("voice command matching (shared fixture)", () => {
  it("uses the shared fixture version", () => {
    expect(fixture.version).toBe(VOICE_CONTROL_VERSION);
  });

  for (const c of fixture.cases) {
    it(`"${c.text}" (${c.isFinal ? "final" : "interim"}, ${String(c.confidence)})`, () => {
      const result = matchVoiceCommand({ text: c.text, isFinal: c.isFinal, confidence: c.confidence });
      if ("command" in c.expect) expect(result).toEqual({ kind: "command", command: c.expect.command });
      else expect(result).toEqual({ kind: "ignored", reason: c.expect.ignored });
    });
  }
});

describe("live microphone stays off", () => {
  it("is not approved in code", () => {
    expect(LIVE_MICROPHONE_APPROVED).toBe(false);
  });
});

describe("explicit activation", () => {
  it("never starts listening on its own, on probe, or from a scripted event", async () => {
    const { adapter, controller } = setup();
    expect(adapter.calls.start).toBe(0);
    await controller.probe();
    expect(adapter.calls.start).toBe(0);
    expect(controller.state().status).toBe("ready");
    expect(controller.activate(SCRIPTED)).toBe(false);
    expect(adapter.calls.start).toBe(0);
  });

  it("will not start before the browser situation is known", () => {
    const { adapter, controller } = setup();
    expect(controller.activate(TAP)).toBe(false);
    expect(adapter.calls.start).toBe(0);
  });

  it("ignores speech before listening starts", async () => {
    const { adapter, controller, intents } = setup({ autoListen: false });
    await controller.probe();
    controller.activate(TAP);
    adapter.say("start");
    expect(intents).toHaveLength(0);
    expect(controller.state().heard[0]?.outcome).toEqual({ kind: "ignored", reason: "not_listening" });
  });

  it("a second tap while starting does not start a second session", async () => {
    const { adapter, controller } = setup({ autoListen: false });
    await controller.probe();
    controller.activate(TAP);
    controller.activate(TAP);
    expect(adapter.calls.start).toBe(1);
  });
});

describe("command recognition", () => {
  it("turns a final command phrase into one intent from voice", async () => {
    const { adapter, intents } = await listening();
    adapter.say("start");
    expect(intents).toEqual([{ command: "start", source: "voice", handling: "immediate", atMs: 1000 }]);
  });

  it("ignores interim guesses, long sentences and low scores", async () => {
    const { adapter, intents, controller } = await listening();
    adapter.say("stop", { isFinal: false });
    adapter.say("please could you stop that", {});
    adapter.say("stop", { confidence: 0.2 });
    expect(intents).toHaveLength(0);
    expect(controller.state().heard.map((h) => h.outcome)).toEqual([
      { kind: "ignored", reason: "low_confidence" },
      { kind: "ignored", reason: "too_long" },
    ]);
  });

  it("ignores a command the current screen does not allow, then accepts it once allowed", async () => {
    const { adapter, intents, controller, advance } = await listening({ policy: { pause: "immediate" } });
    adapter.say("next");
    expect(intents).toHaveLength(0);
    expect(controller.state().heard[0]?.outcome).toEqual({ kind: "ignored", reason: "not_allowed_now" });
    controller.setPolicy({ next: "immediate" });
    advance(2000);
    adapter.say("next");
    expect(intents.map((i) => i.command)).toEqual(["next"]);
  });
});

describe("duplicates and conflicts", () => {
  it("ignores the same command again inside the duplicate window", async () => {
    const { adapter, intents, advance } = await listening();
    adapter.say("pause");
    advance(VOICE_TIMING.duplicateWindowMs - 1);
    adapter.say("pause");
    expect(intents).toHaveLength(1);
    advance(2);
    adapter.say("pause");
    expect(intents).toHaveLength(2);
  });

  it("ignores a different command inside the conflict window", async () => {
    const { adapter, intents, controller, advance } = await listening();
    adapter.say("stop");
    advance(VOICE_TIMING.conflictWindowMs - 100);
    adapter.say("start");
    expect(intents.map((i) => i.command)).toEqual(["stop"]);
    expect(controller.state().heard[0]?.outcome).toEqual({ kind: "ignored", reason: "conflict" });
    advance(200);
    adapter.say("start");
    expect(intents.map((i) => i.command)).toEqual(["stop", "start"]);
  });
});

describe("commands that throw away a recording or end a scored run", () => {
  it("wait for a tap on Confirm; voice can never confirm", async () => {
    const { adapter, intents, controller, advance } = await listening();
    adapter.say("cancel");
    expect(intents).toHaveLength(0);
    expect(controller.state().pending?.command).toBe("cancel");
    advance(2000);
    adapter.say("cancel");
    expect(intents).toHaveLength(0);
    expect(controller.confirm(SCRIPTED)).toBe(false);
    expect(intents).toHaveLength(0);
    expect(controller.confirm(TAP)).toBe(true);
    expect(intents).toEqual([{ command: "cancel", source: "voice", handling: "confirm_by_tap", atMs: 3000 }]);
    expect(controller.state().pending).toBeNull();
  });

  it("expire if nobody taps Confirm in time", async () => {
    const { adapter, intents, controller, advance } = await listening();
    adapter.say("cancel");
    advance(VOICE_TIMING.confirmWindowMs + 1);
    controller.tick();
    expect(controller.state().pending).toBeNull();
    expect(controller.confirm(TAP)).toBe(false);
    expect(intents).toHaveLength(0);
    expect(controller.state().counts.expired).toBe(1);
  });

  it("are dropped when the screen changes and no longer allows them", async () => {
    const { adapter, controller } = await listening();
    adapter.say("cancel");
    controller.setPolicy({ start: "immediate" });
    expect(controller.state().pending).toBeNull();
  });

  it("can be dismissed with Keep going", async () => {
    const { adapter, controller, intents } = await listening();
    adapter.say("cancel");
    controller.dismissConfirmation();
    expect(controller.state().pending).toBeNull();
    expect(controller.confirm(TAP)).toBe(false);
    expect(intents).toHaveLength(0);
  });
});

describe("buttons work without voice (the non-voice alternative)", () => {
  it("taps run allowed commands even when voice is unsupported", async () => {
    const { controller, intents, adapter } = setup({ probe: { status: "unsupported", reason: "no_local_recognition" } });
    await controller.probe();
    expect(controller.activate(TAP)).toBe(false);
    expect(adapter.calls.start).toBe(0);
    expect(controller.tap("pause")).toBe(true);
    expect(controller.tap("next")).toBe(false);
    expect(intents).toEqual([{ command: "pause", source: "tap", handling: "immediate", atMs: 1000 }]);
  });

  it("a tapped cancel still needs Confirm", async () => {
    const { controller, intents } = setup();
    controller.tap("cancel");
    expect(intents).toHaveLength(0);
    controller.confirm(TAP);
    expect(intents[0]).toMatchObject({ command: "cancel", source: "tap" });
  });
});

describe("unsupported, unavailable and permission denial", () => {
  it.each([
    [{ status: "unsupported", reason: "no_local_recognition" }],
    [{ status: "unavailable", reason: "language_pack_missing" }],
    [{ status: "unavailable", reason: "not_approved" }],
    [{ status: "permission_denied", reason: "permission_blocked" }],
  ] as [VoiceProbe][])("does not listen when the browser reports %o", async (probe) => {
    const { controller, adapter } = setup({ probe });
    const state = await controller.probe();
    expect(state.status).toBe(probe.status);
    expect(controller.activate(TAP)).toBe(false);
    expect(adapter.calls.start).toBe(0);
  });

  it("reports a blocked switch or age as unavailable without asking the adapter", async () => {
    const adapter = createMockVoiceAdapter();
    const controller = createVoiceController({ adapter, blockedReason: "age_restricted" });
    const state = await controller.probe();
    expect(state).toMatchObject({ status: "unavailable", reason: "age_restricted" });
    expect(adapter.calls.probe).toBe(0);
    expect(controller.activate(TAP)).toBe(false);
  });

  it("goes to permission denied when the browser refuses at start, and does not retry", async () => {
    const { controller, adapter } = setup({ probe: { status: "permission_required", reason: "permission_prompt" } });
    await controller.probe();
    adapter.setProbe({ status: "permission_denied", reason: "permission_blocked" });
    controller.activate(TAP);
    expect(controller.state()).toMatchObject({ status: "permission_denied", reason: "permission_blocked" });
    expect(controller.activate(TAP)).toBe(false);
    expect(adapter.calls.start).toBe(1);
  });

  it.each([
    ["audio-capture", "error", "audio_capture_failed"],
    ["network", "error", "network_required"],
    ["service-not-allowed", "unavailable", "language_pack_missing"],
    ["language-not-supported", "unavailable", "language_pack_missing"],
    ["other", "error", "unknown_error"],
  ] as const)("maps browser error %s to %s", async (code, status, reason) => {
    const { controller, adapter, intents } = await listening();
    adapter.fail(code);
    expect(controller.state()).toMatchObject({ status, reason });
    adapter.say("start");
    expect(intents).toHaveLength(0);
  });
});

describe("backgrounding, interruption and idle", () => {
  it("stops listening when the page is hidden and needs a new tap", async () => {
    const { controller, adapter, intents } = await listening();
    adapter.say("cancel");
    controller.pageHidden();
    expect(controller.state()).toMatchObject({ status: "interrupted", reason: "page_hidden", pending: null });
    expect(adapter.calls.abort).toBe(1);
    adapter.say("start");
    expect(intents).toHaveLength(0);
    expect(adapter.calls.start).toBe(1);
    expect(controller.activate(TAP)).toBe(true);
    expect(adapter.calls.start).toBe(2);
  });

  it("stops a start that has not begun listening when the page is hidden", async () => {
    const { controller, adapter } = setup({ autoListen: false });
    await controller.probe();
    controller.activate(TAP);
    controller.pageHidden();
    expect(adapter.calls.abort).toBe(1);
    expect(controller.state().status).toBe("interrupted");
  });

  it("reports an end it did not ask for (a call, another app) as interrupted, without restarting", async () => {
    const { controller, adapter } = await listening();
    adapter.endByBrowser();
    expect(controller.state()).toMatchObject({ status: "interrupted", reason: "ended_by_browser" });
    expect(controller.state().counts.interruptions).toBe(1);
    expect(adapter.calls.start).toBe(1);
  });

  it("turns off after the idle limit", async () => {
    const { controller, adapter, advance } = await listening();
    advance(VOICE_TIMING.idleLimitMs + 1);
    controller.tick();
    expect(controller.state()).toMatchObject({ status: "stopped", reason: "idle_timeout" });
    expect(adapter.calls.stop).toBe(1);
  });

  it("Turn off voice stops listening", async () => {
    const { controller, adapter } = await listening();
    controller.deactivate();
    expect(controller.state()).toMatchObject({ status: "stopped", reason: "user_stopped" });
    expect(adapter.listening).toBe(false);
  });
});

describe("the app's own audio", () => {
  it("ignores anything heard while the app speaks or plays a cue, and just after", async () => {
    const { controller, adapter, intents, advance } = await listening();
    controller.setAppAudio(true);
    adapter.say("stop");
    controller.setAppAudio(false);
    advance(VOICE_TIMING.playbackTailMs - 1);
    adapter.say("stop");
    expect(intents).toHaveLength(0);
    expect(controller.state().heard[0]?.outcome).toEqual({ kind: "ignored", reason: "app_audio_playing" });
    advance(2);
    adapter.say("stop");
    expect(intents.map((i) => i.command)).toEqual(["stop"]);
  });
});

describe("phrases for answer games", () => {
  it("passes on final, scored phrases heard while listening, but not the app's own audio", async () => {
    const { controller, adapter, advance } = await listening();
    const phrases: string[] = [];
    controller.onPhrase((p) => phrases.push(p.text));
    adapter.say("Left!");
    adapter.say("right", { isFinal: false });
    adapter.say("up", { confidence: 0.1 });
    controller.setAppAudio(true);
    adapter.say("down");
    controller.setAppAudio(false);
    advance(VOICE_TIMING.playbackTailMs + 1);
    adapter.say("down");
    expect(phrases).toEqual(["left", "down"]);
  });
});

describe("cleanup", () => {
  it("dispose stops listening, clears what was heard and silences every listener", async () => {
    const { controller, adapter, intents } = await listening();
    const onChange = vi.fn();
    controller.onChange(onChange);
    adapter.say("start");
    controller.dispose();
    expect(adapter.calls.abort).toBe(1);
    expect(controller.state()).toMatchObject({ status: "stopped", reason: "disposed", heard: [] });
    const changesAtDispose = onChange.mock.calls.length;
    adapter.say("stop");
    controller.tap("stop");
    expect(controller.activate(TAP)).toBe(false);
    expect(intents.map((i) => i.command)).toEqual(["start"]);
    expect(onChange.mock.calls.length).toBe(changesAtDispose);
    controller.dispose();
  });

  it("keeps only the last few phrases, in memory", async () => {
    const { controller, adapter, advance } = await listening();
    for (let i = 0; i < 9; i += 1) {
      advance(2000);
      adapter.say(`word ${i}`);
    }
    expect(controller.state().heard).toHaveLength(5);
  });
});
