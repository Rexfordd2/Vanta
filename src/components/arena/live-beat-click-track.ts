import {
  readAudioClockSample,
  type LiveBeatTick,
  type LiveBeatTimeline,
} from "@/lib/game/live-beat-clock";

/**
 * Plays a Live Beat timeline as clicks. Beats are scheduled a short way ahead
 * (lookahead), each one placed with a fresh audio-to-camera clock sample.
 * Synthesized clicks only: no audio files, no music.
 */
export type LiveBeatClickTrack = {
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  /** Ticks scheduled so far, for the screen's beat display. */
  ticks(): readonly LiveBeatTick[];
};

const LOOKAHEAD_S = 0.3;
const SCHEDULER_MS = 50;
const START_LEAD_S = 0.5;
const RESUME_LEAD_S = 0.4;

function frequencyFor(tick: LiveBeatTick): number {
  if (tick.kind === "count_in") return tick.accent ? 880 : 660;
  if (tick.kind === "sub") return 520;
  return tick.accent ? 1_000 : 800;
}

export function createLiveBeatClickTrack(
  context: AudioContext,
  timeline: LiveBeatTimeline,
  options: {
    /** Called when the browser stops the audio itself (a call, another app, the screen locking). */
    onInterrupted?: () => void;
  } = {}
): LiveBeatClickTrack {
  const nodes = new Map<number, OscillatorNode>();
  const all: LiveBeatTick[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let playing = false;

  function schedule(tick: LiveBeatTick) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const at = tick.audioTimeS;
    osc.frequency.value = frequencyFor(tick);
    const level = tick.kind === "sub" ? 0.12 : 0.3;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.08);
    osc.connect(gain).connect(context.destination);
    osc.start(at);
    osc.stop(at + 0.1);
    nodes.set(tick.id, osc);
    osc.onended = () => nodes.delete(tick.id);
  }

  function pump() {
    if (!playing) return;
    const sample = readAudioClockSample(context, performance.now());
    for (const tick of timeline.pull(context.currentTime + LOOKAHEAD_S, sample)) {
      all.push(tick);
      schedule(tick);
    }
  }

  function cancel(ids: readonly number[]) {
    const drop = new Set(ids);
    for (const id of ids) {
      const node = nodes.get(id);
      try {
        node?.stop();
      } catch {
        /* already stopped */
      }
      nodes.delete(id);
    }
    for (let i = all.length - 1; i >= 0; i -= 1) if (drop.has(all[i]!.id)) all.splice(i, 1);
  }

  function loop(on: boolean) {
    if (timer) clearInterval(timer);
    timer = on ? setInterval(pump, SCHEDULER_MS) : null;
  }

  const onState = () => {
    if (playing && context.state !== "running") options.onInterrupted?.();
  };
  context.addEventListener?.("statechange", onState);

  return {
    start() {
      void context.resume?.().catch(() => undefined);
      all.length = 0;
      timeline.start(context.currentTime + START_LEAD_S);
      playing = true;
      pump();
      loop(true);
    },
    pause() {
      if (!playing) return;
      playing = false;
      loop(false);
      cancel(timeline.pause(context.currentTime));
    },
    resume() {
      if (playing) return;
      void context.resume?.().catch(() => undefined);
      timeline.resume(context.currentTime + RESUME_LEAD_S);
      playing = true;
      pump();
      loop(true);
    },
    stop() {
      playing = false;
      loop(false);
      cancel([...nodes.keys()]);
      context.removeEventListener?.("statechange", onState);
    },
    ticks: () => all,
  };
}
