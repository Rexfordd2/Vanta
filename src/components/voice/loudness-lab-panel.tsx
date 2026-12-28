"use client";

import { useState } from "react";
import {
  PROPOSED_LOUDNESS_RULES,
  calibrateRoom,
  createFakeLevelSource,
  createOnsetDetector,
  judgeShoutRound,
  summarizeShout,
  type LevelFrame,
  type RoomCalibration,
  type ShoutOutcome,
  type SoundOnset,
} from "@/lib/voice/sound-level";

const smallButton = "rounded-sm border border-edge px-3 py-1.5 text-sm";
const now = () => performance.now();

const QUIET_ROOM_DBFS = -55;
const NOISY_ROOM_DBFS = -20;
const SHOUT_DBFS = -12;

/** Runs scripted levels through the real detector and returns the onsets it found. */
function onsetsFrom(frames: readonly LevelFrame[], thresholdDbfs: number): SoundOnset[] {
  const detector = createOnsetDetector(thresholdDbfs);
  const found: SoundOnset[] = [];
  for (const frame of frames) {
    const onset = detector.push(frame);
    if (onset) found.push(onset);
  }
  return found;
}

const outcomeText = (outcome: ShoutOutcome) => {
  if (outcome.status === 'hit') return `Heard at ${Math.round(outcome.elapsedMs)} ms`;
  if (outcome.status === 'early') return 'Too early';
  return 'Missed';
};

/**
 * Shout on Cue with fake sound levels. Every level here is scripted by a
 * button; the microphone is never used. The numbers go through the same
 * calibration, onset detector and judge a live version would use.
 */
export function LoudnessLabPanel() {
  const [room, setRoom] = useState<RoomCalibration | null>(null);
  const [roomLevel, setRoomLevel] = useState(QUIET_ROOM_DBFS);
  const [cueAt, setCueAt] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<ShoutOutcome[]>([]);

  const listen = (dbfs: number) => {
    const source = createFakeLevelSource([{ dbfs, forMs: PROPOSED_LOUDNESS_RULES.calibrationMs + 100 }]);
    setRoom(calibrateRoom(source.frames()));
    setRoomLevel(dbfs);
    setCueAt(null);
  };

  const shout = (offsetMs: number) => {
    if (room?.status !== 'ready') return;
    const shoutAt = now() + offsetMs;
    const source = createFakeLevelSource(
      [
        { dbfs: roomLevel, forMs: 200 },
        { dbfs: SHOUT_DBFS, forMs: 300 },
        { dbfs: roomLevel, forMs: 200 },
      ],
      { startAtMs: shoutAt - 200 },
    );
    const onsets = onsetsFrom(source.frames(), room.thresholdDbfs);
    const outcome = cueAt == null ? ({ status: 'early', elapsedMs: 0 } as const) : judgeShoutRound(cueAt, onsets);
    setOutcomes(previous => [...previous, outcome]);
    setCueAt(null);
  };

  const summary = summarizeShout(outcomes);

  return (
    <section className="rounded-sm border border-edge p-3 text-sm" aria-label="Shout on Cue" data-testid="loudness-lab">
      <h2 className="text-xs uppercase tracking-wide text-fg-muted">Shout on Cue (sound level only, fake levels)</h2>
      <p className="mt-1 text-xs text-fg-muted">Only how loud, never words. These buttons pretend to be the room and your voice; the microphone stays off.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={smallButton} onClick={() => listen(QUIET_ROOM_DBFS)} data-testid="loudness-quiet-room">
          Quiet room
        </button>
        <button type="button" className={smallButton} onClick={() => listen(NOISY_ROOM_DBFS)} data-testid="loudness-noisy-room">
          Noisy room
        </button>
      </div>
      <p className="mt-2 text-xs" data-testid="loudness-room">
        {room == null
          ? 'Listen to the room first.'
          : room.status === 'ready'
            ? `Room ready. A sound has to pass ${Math.round(room.thresholdDbfs)} dB.`
            : room.status === 'too_noisy'
              ? 'Too noisy to play here. Try a quieter spot.'
              : 'Keep quiet a little longer.'}
      </p>
      {room?.status === 'ready' ? (
        <>
          <p className="mt-2 text-3xl font-semibold" data-testid="loudness-cue">
            {cueAt == null ? 'Wait for it' : 'NOW'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={smallButton} onClick={() => setCueAt(now())} data-testid="loudness-show-cue">
              Show cue
            </button>
            <button type="button" className={smallButton} onClick={() => shout(400)} data-testid="loudness-shout">
              Pretend to shout
            </button>
            <button type="button" className={smallButton} onClick={() => shout(-500)} data-testid="loudness-shout-early">
              Pretend to shout early
            </button>
          </div>
        </>
      ) : null}
      <ol className="mt-2 list-decimal pl-5 text-xs" data-testid="loudness-outcomes">
        {outcomes.map((outcome, index) => (
          <li key={index}>{outcomeText(outcome)}</li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-fg-muted" data-testid="loudness-summary">
        {summary.hits} heard, {summary.early} early, {summary.missed} missed.
        {summary.medianMs != null ? ` Typical ${summary.medianMs} ms (sound-level estimate, includes the phone's audio delay).` : ''}
      </p>
    </section>
  );
}
