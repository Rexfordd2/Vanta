// @vitest-environment jsdom
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VoiceControlBar } from "@/components/voice/voice-control-bar";
import { FLAGS } from "@/config/feature-flags";
import { VANTA_NEVER_BY_VOICE, VANTA_VOICE_POLICIES } from "@/lib/voice/vanta-voice-policies";
import { VOICE_COMMANDS, createMockVoiceAdapter, createVoiceController } from "@/lib/voice/voice-control";

const root = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "tests" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("Vanta microphone stays blocked", () => {
  it("keeps microphone=() in the site's Permissions-Policy", () => {
    const config = read("next.config.ts");
    expect(config).toContain("microphone=()");
    expect(config).not.toMatch(/microphone=\(self\)/);
  });

  it("leaves both voice switches off by default", () => {
    expect(FLAGS.voiceLab).toBe(false);
    expect(FLAGS.voiceCommands).toBe(false);
  });

  it("has no app code that asks for audio or builds a recognizer outside the local-only adapter", () => {
    const files = sourceFiles(resolve(root, "src"));
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const rel = file.slice(root.length + 1);
      expect(text, rel).not.toMatch(/audio:\s*true/);
      if (!rel.endsWith("voice-browser-adapter.ts")) {
        expect(text, rel).not.toMatch(/new\s+\w*SpeechRecognition\b/);
        expect(text, rel).not.toMatch(/webkitSpeechRecognition\s*\(/);
      }
      // Only tests may pass an approval override to the adapter.
      expect(text, rel).not.toMatch(/createLocalSpeechAdapter\(\s*\{[^}]*approved\s*:/);
    }
  });
});

describe("Vanta voice policies", () => {
  it("never offers grading, submitting, saving or deleting by voice", () => {
    for (const policy of Object.values(VANTA_VOICE_POLICIES)) {
      for (const key of Object.keys(policy)) {
        expect(VOICE_COMMANDS as readonly string[]).toContain(key);
        expect(VANTA_NEVER_BY_VOICE as readonly string[]).not.toContain(key);
      }
    }
  });

  it("protects recordings and scored runs with a tap on Confirm", () => {
    expect(VANTA_VOICE_POLICIES.capture_recording.cancel).toBe("confirm_by_tap");
    expect(VANTA_VOICE_POLICIES.capture_review.cancel).toBe("confirm_by_tap");
    expect(VANTA_VOICE_POLICIES.capture_review.start).toBe("confirm_by_tap");
    expect(VANTA_VOICE_POLICIES.game_playing.stop).toBe("confirm_by_tap");
    expect(VANTA_VOICE_POLICIES.game_paused.stop).toBe("confirm_by_tap");
    expect(VANTA_VOICE_POLICIES.workout_active.stop).toBe("confirm_by_tap");
    expect(VANTA_VOICE_POLICIES.capture_ready.start).toBe("countdown");
  });

  it("lets stop end a countdown at once, since nothing is recorded yet", () => {
    expect(VANTA_VOICE_POLICIES.capture_countdown).toEqual({ stop: "immediate", cancel: "immediate" });
  });
});

describe("VoiceControlBar", () => {
  function renderBar(probe = { status: "unsupported", reason: "no_local_recognition" } as const) {
    const adapter = createMockVoiceAdapter({ probe });
    const controller = createVoiceController({ adapter, policy: VANTA_VOICE_POLICIES.capture_recording });
    const onIntent = vi.fn();
    controller.onIntent(onIntent);
    const view = () => (
      <VoiceControlBar
        state={controller.state()}
        onActivate={(e) => controller.activate(e)}
        onDeactivate={() => controller.deactivate()}
        onTap={(c) => controller.tap(c)}
        onConfirm={(e) => controller.confirm(e)}
        onDismiss={() => controller.dismissConfirmation()}
      />
    );
    const utils = render(view());
    const rerender = () => utils.rerender(view());
    return { adapter, controller, onIntent, rerender };
  }

  it("shows a tap button for every allowed command when voice is unsupported", async () => {
    const { controller, rerender } = renderBar();
    await controller.probe();
    rerender();
    expect(screen.getByTestId("voice-status").dataset.status).toBe("unsupported");
    expect((screen.getByTestId("voice-turn-on") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("voice-tap-stop")).toBeTruthy();
    expect(screen.getByTestId("voice-tap-cancel")).toBeTruthy();
    expect(screen.queryByTestId("voice-tap-start")).toBeNull();
  });

  it("stops recording from the Stop button", async () => {
    const { controller, onIntent, rerender } = renderBar();
    await controller.probe();
    rerender();
    fireEvent.click(screen.getByTestId("voice-tap-stop"));
    expect(onIntent).toHaveBeenCalledWith(expect.objectContaining({ command: "stop", source: "tap" }));
  });

  it("shows Confirm for cancel, and a scripted click cannot confirm it", async () => {
    const { controller, onIntent, rerender } = renderBar();
    await controller.probe();
    controller.tap("cancel");
    rerender();
    expect(screen.getByTestId("voice-confirm")).toBeTruthy();
    // Events made by a script are not trusted, as an accidental or injected click would be.
    fireEvent.click(screen.getByTestId("voice-confirm-yes"));
    expect(onIntent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("voice-confirm-no"));
    rerender();
    expect(screen.queryByTestId("voice-confirm")).toBeNull();
  });

  it("does not start listening from a scripted click", async () => {
    const { controller, adapter, rerender } = renderBar({ status: "ready", reason: null } as never);
    await controller.probe();
    rerender();
    fireEvent.click(screen.getByTestId("voice-turn-on"));
    expect(adapter.calls.start).toBe(0);
  });
});
