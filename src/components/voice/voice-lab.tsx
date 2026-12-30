"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { LoudnessLabPanel } from "@/components/voice/loudness-lab-panel";
import { VoiceControlBar } from "@/components/voice/voice-control-bar";
import { useVoiceController } from "@/components/voice/use-voice-controller";
import {
  VOICE_COMMANDS,
  VOICE_COMMAND_LABELS,
  createMockVoiceAdapter,
  type VoiceIntent,
  type VoiceProbe,
} from "@/lib/voice/voice-control";
import {
  VANTA_VOICE_CONTEXT_LABELS,
  VANTA_VOICE_EFFECTS,
  VANTA_VOICE_POLICIES,
  type VantaVoiceContext,
} from "@/lib/voice/vanta-voice-policies";

type Scenario = "ready" | "permission_required" | "permission_denied" | "unsupported" | "language_pack";

const SCENARIOS: Record<Scenario, { label: string; probe: VoiceProbe }> = {
  ready: { label: "Microphone already allowed", probe: { status: "ready", reason: null } },
  permission_required: { label: "Browser will ask", probe: { status: "permission_required", reason: "permission_prompt" } },
  permission_denied: { label: "Microphone blocked", probe: { status: "permission_denied", reason: "permission_blocked" } },
  unsupported: { label: "No local recognition (iPhone, Android)", probe: { status: "unsupported", reason: "no_local_recognition" } },
  language_pack: { label: "Language pack not installed", probe: { status: "unavailable", reason: "language_pack_missing" } },
};

/**
 * Preview-only voice lab. Every "heard" phrase is typed or tapped here and
 * goes through the mock adapter. The microphone is never used.
 */
export function VoiceLab() {
  const [scenario, setScenario] = useState<Scenario>("permission_required");
  const [context, setContext] = useState<VantaVoiceContext>("capture_ready");
  const [typed, setTyped] = useState("");
  const [intents, setIntents] = useState<VoiceIntent[]>([]);
  const [appSpeaking, setAppSpeaking] = useState(false);

  const adapter = useMemo(() => createMockVoiceAdapter({ probe: SCENARIOS[scenario].probe }), [scenario]);
  const voice = useVoiceController({
    adapter,
    policy: VANTA_VOICE_POLICIES[context],
    onIntent: (intent) => setIntents((prev) => [intent, ...prev].slice(0, 10)),
  });

  const toggleAppSpeaking = () => {
    const next = !appSpeaking;
    setAppSpeaking(next);
    voice.setAppAudio(next);
  };

  return (
    <div className="space-y-4" data-testid="voice-lab">
      <p className="text-sm text-fg-muted">
        Test only. Nothing here uses the microphone. Phrases you tap or type are treated as if they were heard.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="block text-xs text-fg-muted">Browser situation</span>
          <select
            className="mt-1 w-full rounded-sm border border-edge bg-raised p-2"
            value={scenario}
            onChange={(e) => setScenario(e.target.value as Scenario)}
            data-testid="voice-lab-scenario"
          >
            {(Object.keys(SCENARIOS) as Scenario[]).map((key) => (
              <option key={key} value={key}>
                {SCENARIOS[key].label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs text-fg-muted">Screen</span>
          <select
            className="mt-1 w-full rounded-sm border border-edge bg-raised p-2"
            value={context}
            onChange={(e) => setContext(e.target.value as VantaVoiceContext)}
            data-testid="voice-lab-context"
          >
            {(Object.keys(VANTA_VOICE_POLICIES) as VantaVoiceContext[]).map((key) => (
              <option key={key} value={key}>
                {VANTA_VOICE_CONTEXT_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <VoiceControlBar
        state={voice.state}
        effects={VANTA_VOICE_EFFECTS[context]}
        onActivate={voice.activate}
        onDeactivate={voice.deactivate}
        onTap={voice.tap}
        onConfirm={voice.confirm}
        onDismiss={voice.dismiss}
      />

      <section className="rounded-sm border border-edge p-3 text-sm" aria-label="Pretend to speak">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Pretend to say</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {VOICE_COMMANDS.map((command) => (
            <Button key={command} size="sm" variant="ghost" onClick={() => adapter.say(command)} data-testid={`voice-lab-say-${command}`}>
              “{VOICE_COMMAND_LABELS[command]}”
            </Button>
          ))}
        </div>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            adapter.say(typed);
            setTyped("");
          }}
        >
          <input
            className="flex-1 rounded-sm border border-edge bg-raised p-2"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Type a phrase, like stop recording now"
            aria-label="Phrase heard"
            data-testid="voice-lab-typed"
          />
          <Button size="sm" type="submit" variant="secondary">
            Hear it
          </Button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={toggleAppSpeaking} aria-pressed={appSpeaking} data-testid="voice-lab-app-speaking">
            {appSpeaking ? "App stopped speaking" : "App is speaking a cue"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => adapter.endByBrowser()} data-testid="voice-lab-browser-ends">
            Browser stops listening
          </Button>
          <Button size="sm" variant="ghost" onClick={() => adapter.fail("audio-capture")} data-testid="voice-lab-mic-fails">
            Microphone fails
          </Button>
        </div>
      </section>

      <section className="rounded-sm border border-edge p-3 text-sm" aria-label="What happened">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Heard</h2>
        <ul className="mt-2 space-y-1" data-testid="voice-lab-heard">
          {(voice.state?.heard ?? []).map((h, i) => (
            <li key={`${h.atMs}-${i}`}>
              “{h.text}”: {h.outcome.kind === "command" ? `command ${h.outcome.command}` : `ignored (${h.outcome.reason.replace(/_/g, " ")})`}
            </li>
          ))}
        </ul>
        <h2 className="mt-3 text-xs font-semibold uppercase tracking-wide text-fg-muted">Commands run</h2>
        <ul className="mt-2 space-y-1" data-testid="voice-lab-intents">
          {intents.map((intent, i) => (
            <li key={`${intent.atMs}-${i}`}>
              {VOICE_COMMAND_LABELS[intent.command]} by {intent.source}
              {intent.handling === "countdown" ? " (after countdown)" : intent.handling === "confirm_by_tap" ? " (confirmed by tap)" : ""}
            </li>
          ))}
        </ul>
      </section>
      <LoudnessLabPanel />
    </div>
  );
}
