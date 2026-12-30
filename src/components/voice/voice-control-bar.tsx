"use client";

import { Button } from "@/components/ui/button";
import {
  VOICE_COMMANDS,
  VOICE_COMMAND_LABELS,
  VOICE_STATUS_COPY,
  type VoiceCommand,
  type VoiceControllerState,
} from "@/lib/voice/voice-control";

/**
 * Voice status plus a tap button for every command the screen allows (the
 * non-voice alternative), and the Confirm step for commands that throw away
 * a recording or end a scored run. Confirm is a tap only.
 */
export function VoiceControlBar({
  state,
  effects,
  onActivate,
  onDeactivate,
  onTap,
  onConfirm,
  onDismiss,
}: {
  state: VoiceControllerState | null;
  effects?: Partial<Record<VoiceCommand, string>>;
  onActivate: (event: { isTrusted: boolean }) => void;
  onDeactivate: () => void;
  onTap: (command: VoiceCommand) => void;
  onConfirm: (event: { isTrusted: boolean }) => void;
  onDismiss: () => void;
}) {
  if (!state) return null;
  const listening = state.status === "listening";
  const canTurnOn = state.status === "ready" || state.status === "permission_required" || state.status === "interrupted" || state.status === "stopped";
  const allowed = VOICE_COMMANDS.filter((c) => state.policy[c]);
  const pending = state.pending;

  return (
    <section aria-label="Voice and button controls" className="rounded-sm border border-edge bg-depth p-3 text-sm" data-testid="voice-control-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" aria-live="polite" data-testid="voice-status" data-status={state.status} data-reason={state.reason ?? ""}>
          {VOICE_STATUS_COPY[state.status]}
        </p>
        {listening ? (
          <Button size="sm" variant="secondary" onClick={() => onDeactivate()} data-testid="voice-turn-off">
            Turn off voice
          </Button>
        ) : (
          <Button
            size="sm"
            variant="coach"
            disabled={!canTurnOn}
            onClick={(e) => onActivate({ isTrusted: e.isTrusted })}
            data-testid="voice-turn-on"
          >
            Turn on voice
          </Button>
        )}
      </div>

      {pending ? (
        <div role="alertdialog" aria-label="Confirm command" className="mt-3 rounded-sm border border-signal-red/35 p-3" data-testid="voice-confirm">
          <p>{effects?.[pending.command] ?? `${VOICE_COMMAND_LABELS[pending.command]} needs a tap to confirm.`}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="danger" onClick={(e) => onConfirm({ isTrusted: e.isTrusted })} data-testid="voice-confirm-yes">
              Confirm {VOICE_COMMAND_LABELS[pending.command]}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onDismiss()} data-testid="voice-confirm-no">
              Keep going
            </Button>
          </div>
        </div>
      ) : null}

      {allowed.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2" data-testid="voice-tap-buttons">
          {allowed.map((command) => (
            <Button key={command} size="sm" variant="secondary" onClick={() => onTap(command)} data-testid={`voice-tap-${command}`}>
              {VOICE_COMMAND_LABELS[command]}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
