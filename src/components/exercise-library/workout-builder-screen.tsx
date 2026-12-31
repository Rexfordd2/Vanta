"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FIT_LABELS, LEVEL_LABELS, gradeHref } from "@/lib/exercise-library/catalog";
import {
  BLOCK_LABELS,
  GOAL_LABELS,
  GOAL_ORDER,
  KIT_LABELS,
  KIT_ORDER,
  MINUTE_OPTIONS,
  WORKOUT_INTENT_LABELS,
  WORKOUT_INTENT_ORDER,
  buildWorkout,
  deleteSavedWorkout,
  loadSavedWorkouts,
  restoreWorkout,
  saveWorkout,
  swapItem,
  workoutTitle,
  type KitBucket,
  type SavedWorkout,
  type Workout,
  type WorkoutBlock,
  type WorkoutGoal,
  type WorkoutIntent,
  type WorkoutMinutes,
} from "@/lib/exercise-library/builder";
import type { ExerciseLevel } from "@/lib/exercise-library/types";

const LEVELS: readonly ExerciseLevel[] = [1, 2, 3];

function chip(active: boolean) {
  return cn(
    focusRingClass,
    "min-h-[2.5rem] rounded-sm border px-3 py-2 text-xs font-mono uppercase tracking-[0.12em]",
    active ? "border-signal-red bg-signal-red/10 text-fg" : "border-edge bg-depth text-fg-subtle"
  );
}

function Choice<T extends string | number>({
  label,
  id,
  options,
  value,
  onChange,
  text,
}: {
  label: string;
  id: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  text: (v: T) => string;
}) {
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="label mb-2">
        {label}
      </p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={String(o)} type="button" aria-pressed={value === o} onClick={() => onChange(o)} className={chip(value === o)}>
            {text(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

function newSeed(): number {
  return Math.floor(Math.random() * 1_000_000) + 1;
}

/**
 * Workout builder: goal, level, intent, time and kit in; a session in
 * training order out, with each exercise one tap from a camera grade.
 * Saved workouts stay in this browser.
 */
export function WorkoutBuilderScreen({ seedSource = newSeed }: { seedSource?: () => number } = {}) {
  const [goal, setGoal] = useState<WorkoutGoal>("allround");
  const [level, setLevel] = useState<ExerciseLevel>(1);
  const [intent, setIntent] = useState<WorkoutIntent>("strength");
  const [minutes, setMinutes] = useState<WorkoutMinutes>(30);
  const [kit, setKit] = useState<KitBucket[]>([]);
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [saved, setSaved] = useState<SavedWorkout[]>([]);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  useEffect(() => setSaved(loadSavedWorkouts()), []);

  const build = (seed: number) => {
    setWorkout(buildWorkout({ goal, level, intent, minutes, kit, seed }));
    setSavedNote(null);
  };

  const toggleKit = (k: KitBucket) => setKit((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const blocks = useMemo(() => {
    if (!workout) return [];
    const out: { block: WorkoutBlock; rows: { index: number }[] }[] = [];
    workout.items.forEach((item, index) => {
      const last = out[out.length - 1];
      if (last && last.block === item.block) last.rows.push({ index });
      else out.push({ block: item.block, rows: [{ index }] });
    });
    return out;
  }, [workout]);

  return (
    <div className="space-y-5" data-testid="workout-builder-screen">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-fg">Build a workout</h2>
        <p className="text-sm text-fg-muted">Pick what the session is for. Vanta lays it out in training order, and every exercise can be filmed and graded.</p>
      </div>

      <Choice label="Goal" id="wb-goal" options={GOAL_ORDER} value={goal} onChange={setGoal} text={(g) => GOAL_LABELS[g]} />
      <Choice label="Level" id="wb-level" options={LEVELS} value={level} onChange={setLevel} text={(l) => LEVEL_LABELS[l]} />
      <Choice label="Intent" id="wb-intent" options={WORKOUT_INTENT_ORDER} value={intent} onChange={setIntent} text={(i) => WORKOUT_INTENT_LABELS[i]} />
      <Choice label="Time" id="wb-time" options={MINUTE_OPTIONS} value={minutes} onChange={setMinutes} text={(m) => `${m} min`} />

      <div role="group" aria-labelledby="wb-kit">
        <p id="wb-kit" className="label mb-1">
          Kit you have
        </p>
        <p className="mb-2 text-xs text-fg-subtle">Bodyweight and a wall are always in.</p>
        <div className="flex flex-wrap gap-2">
          {KIT_ORDER.map((k) => (
            <button key={k} type="button" aria-pressed={kit.includes(k)} onClick={() => toggleKit(k)} className={chip(kit.includes(k))}>
              {KIT_LABELS[k]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => build(seedSource())} data-testid="build-workout">
          {workout ? "Build again" : "Build it"}
        </Button>
        <Link href="/app/grade/movement-lab/library" className={linkButtonClasses({ size: "sm" })}>
          Exercise library
        </Link>
      </div>

      {workout ? (
        <section aria-labelledby="wb-result" className="space-y-3" data-testid="workout-result">
          <h3 id="wb-result" className="text-base font-semibold text-fg">
            {workoutTitle(workout.input)}
          </h3>
          {workout.missing > 0 ? (
            <p className="text-xs text-fg-muted">
              {workout.missing === 1 ? "One slot" : `${workout.missing} slots`} had nothing that fits your kit and level, so the session is a little shorter. Adding kit fills it.
            </p>
          ) : null}
          {blocks.map(({ block, rows }) => (
            <div key={block} className="rounded-md border border-edge bg-depth px-4 py-2" data-testid={`block-${block}`}>
              <p className="py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-vanta-lime">{BLOCK_LABELS[block]}</p>
              <ul>
                {rows.map(({ index }) => {
                  const item = workout.items[index]!;
                  const e = item.exercise;
                  return (
                    <li key={`${index}-${e.id}`} className="flex items-start justify-between gap-3 border-t border-edge py-3 first:border-t-0">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-fg">{e.name}</p>
                        <p className="text-xs text-fg-muted">{item.prescription}</p>
                        <p className="text-xs text-fg-subtle">
                          {LEVEL_LABELS[e.level]} · {FIT_LABELS[e.camera.fit]}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1">
                        <Link href={gradeHref(e)} className={linkButtonClasses({ size: "sm" })} aria-label={`Grade ${e.name}`}>
                          Grade it
                        </Link>
                        <Button size="sm" variant="secondary" onClick={() => setWorkout(swapItem(workout, index))} aria-label={`Swap ${e.name}`}>
                          Swap
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setSaved(saveWorkout(workout));
                setSavedNote("Saved on this device.");
              }}
              data-testid="save-workout"
            >
              Save
            </Button>
            <Button size="sm" variant="secondary" onClick={() => build(seedSource())}>
              Shuffle
            </Button>
          </div>
          {savedNote ? (
            <p className="text-xs text-fg-subtle" aria-live="polite">
              {savedNote}
            </p>
          ) : null}
        </section>
      ) : null}

      {saved.length ? (
        <section aria-labelledby="wb-saved" className="space-y-2" data-testid="saved-workouts">
          <h3 id="wb-saved" className="label">
            Saved on this device
          </h3>
          <ul className="space-y-2">
            {saved.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 rounded-md border border-edge bg-depth px-4 py-2">
                <span className="text-sm text-fg">{s.title}</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setWorkout(restoreWorkout(s))}>
                    Open
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setSaved(deleteSavedWorkout(s.id))} aria-label={`Delete ${s.title}`}>
                    Delete
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
