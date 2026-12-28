/**
 * Live coach outputs: where a chosen cue goes.
 *
 * - Visual: the cue text on the camera view (always on unless silent).
 * - Spoken: the browser's own local text to speech (speechSynthesis), only
 *   when the athlete turns it on and the browser has it. It never asks for
 *   or uses the microphone, and there is no voice input.
 * - Haptic: a short vibration where the browser supports it (most Android
 *   browsers; iPhone Safari does not), only when turned on.
 * - Silent: nothing during the set; the summary after the set still shows.
 *
 * Settings live in memory for the session only.
 */

import type { LiveCoachCue } from "@/lib/capture/live-coach-engine";

export interface LiveCoachOutputSettings {
  silent: boolean;
  speech: boolean;
  haptics: boolean;
}

export const DEFAULT_LIVE_COACH_OUTPUT: LiveCoachOutputSettings = {
  silent: false,
  speech: false,
  haptics: false,
};

/** One short pulse. Display pacing only. */
const HAPTIC_PATTERN_MS = [40];

export interface SpeechAdapter {
  speak(text: string, handlers: { onEnd: () => void; onInterrupted: () => void }): void;
  cancel(): void;
}

export interface HapticAdapter {
  pulse(pattern: number[]): void;
}

export function browserSpeechAdapter(): SpeechAdapter | null {
  if (typeof window === "undefined") return null;
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  if (!synth || typeof Utterance !== "function") return null;
  return {
    speak(text, handlers) {
      const utterance = new Utterance(text);
      utterance.rate = 1;
      utterance.onend = () => handlers.onEnd();
      utterance.onerror = () => handlers.onInterrupted();
      synth.speak(utterance);
    },
    cancel() {
      synth.cancel();
    },
  };
}

export function browserHapticAdapter(): HapticAdapter | null {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return null;
  return {
    pulse(pattern) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Some browsers throw when vibration is blocked; feedback stays visual.
      }
    },
  };
}

export interface LiveCoachOutputStats {
  spoken: number;
  speechInterrupted: number;
  pulses: number;
}

export interface LiveCoachOutputs {
  /** Deliver a newly shown cue to the enabled non-visual outputs. */
  deliver(cue: LiveCoachCue, settings: LiveCoachOutputSettings): void;
  /** Stop any speech in progress (tracking lost, camera stopped, set ended). */
  cancel(): void;
  stats(): LiveCoachOutputStats;
  supports(): { speech: boolean; haptics: boolean };
}

export function createLiveCoachOutputs(adapters: {
  speech: SpeechAdapter | null;
  haptics: HapticAdapter | null;
}): LiveCoachOutputs {
  let speaking = false;
  const stats: LiveCoachOutputStats = { spoken: 0, speechInterrupted: 0, pulses: 0 };

  function cancel() {
    if (!adapters.speech) return;
    if (speaking) stats.speechInterrupted += 1;
    speaking = false;
    try {
      adapters.speech.cancel();
    } catch {
      // Ignore: the cue is still on screen.
    }
  }

  return {
    deliver(cue, settings) {
      if (settings.silent) return;
      if (settings.speech && adapters.speech) {
        // Never queue cues: a new cue replaces anything still being spoken.
        cancel();
        speaking = true;
        stats.spoken += 1;
        try {
          adapters.speech.speak(cue.text, {
            onEnd: () => {
              speaking = false;
            },
            onInterrupted: () => {
              if (speaking) stats.speechInterrupted += 1;
              speaking = false;
            },
          });
        } catch {
          speaking = false;
          stats.speechInterrupted += 1;
        }
      }
      if (settings.haptics && adapters.haptics) {
        adapters.haptics.pulse(HAPTIC_PATTERN_MS);
        stats.pulses += 1;
      }
    },
    cancel,
    stats: () => ({ ...stats }),
    supports: () => ({ speech: adapters.speech != null, haptics: adapters.haptics != null }),
  };
}
