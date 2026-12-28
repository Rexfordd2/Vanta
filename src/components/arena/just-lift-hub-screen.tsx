"use client";

import { useMemo, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses, focusRingClass } from "@/components/ui/button";
import { ScoreChip } from "@/components/ui/score-chip";
import { EmptyState } from "@/components/ui/empty-state";
import { COPY } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";
import { startJustLiftArenaAttemptAction } from "@/app/app/arena-just-lift-actions";
import {
  JUST_LIFT_LOAD_COPY,
  JUST_LIFT_LOAD_CLASSES,
  JUST_LIFT_OBJECTIVE_COPY,
  JUST_LIFT_OBJECTIVES,
  JUST_LIFT_SAFETY_COPY,
  isJustLiftPath,
  listJustLiftArenaMovements,
  type JustLiftLoadClass,
  type JustLiftObjective,
  type JustLiftPath,
  type JustLiftPersonalRecord,
} from "@/lib/arena/just-lift";
import { listChallengesForMode } from "@/lib/game/training-game-config";

function ChoiceButton({
  selected,
  label,
  detail,
  onClick,
}: {
  selected: boolean;
  label: string;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-sm border px-3 py-3 text-left transition-colors duration-vanta",
        focusRingClass,
        selected
          ? "border-signal-red/70 bg-signal-red/10 text-fg"
          : "border-edge/70 bg-depth/40 text-fg-muted hover:border-edge-strong hover:text-fg"
      )}
    >
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em]">{label}</p>
      {detail ? <p className="mt-1 text-xs leading-snug text-fg-subtle">{detail}</p> : null}
    </button>
  );
}

function PersonalBestPanel({ records }: { records: JustLiftPersonalRecord[] }) {
  if (records.length === 0) {
    return (
      <EmptyState compact title={COPY.arena.justLift.emptyBest} />
    );
  }
  return (
    <Card flush>
      <div className="space-y-3 p-4 sm:p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
          Personal best
        </p>
        <ul className="space-y-2">
          {records.slice(0, 4).map((record) => (
            <li key={record.comparableKey} className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm text-fg-muted">{record.label}</p>
              <ScoreChip score={record.score} size="xs" />
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

export function JustLiftHubScreen({
  records,
  liveBeatHref = null,
}: {
  records: JustLiftPersonalRecord[];
  /** Live Beat (camera, adults beta). Null hides the link. */
  liveBeatHref?: string | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathParam = searchParams.get("path");
  const view: JustLiftPath | "home" = isJustLiftPath(pathParam ?? "")
    ? (pathParam as JustLiftPath)
    : "home";

  const movements = useMemo(() => listJustLiftArenaMovements(), []);
  const challenges = useMemo(() => listChallengesForMode("just-lift"), []);
  const [exerciseType, setExerciseType] = useState(movements[0]?.exerciseType ?? "squat");
  const [objective, setObjective] = useState<JustLiftObjective>("rhythm");
  const [loadClass, setLoadClass] = useState<JustLiftLoadClass>("bodyweight");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function setPath(next: JustLiftPath | "home") {
    const url =
      next === "home"
        ? "/app/arena/games/just-lift"
        : `/app/arena/games/just-lift?path=${next}`;
    router.replace(url as Route);
  }

  function startAttempt(input: Parameters<typeof startJustLiftArenaAttemptAction>[0]) {
    startTransition(async () => {
      setError(null);
      const created = await startJustLiftArenaAttemptAction(input);
      if (!created.ok) {
        setError(created.error);
        return;
      }
      router.push(`/app/arena/games/just-lift/attempt/${created.attemptId}` as Route);
    });
  }

  return (
    <>
      <AthleteHeader
        title="Just Lift"
        back={{
          href: (view === "home" ? "/app/arena" : "/app/arena/games/just-lift") as Route,
          label: view === "home" ? "Arena" : "Just Lift",
        }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {COPY.arena.justLift.title}
          </h2>
          <p className="text-sm text-fg-muted">{JUST_LIFT_SAFETY_COPY}</p>
        </header>

        {view === "home" ? (
          <>
            <section className="grid grid-cols-1 gap-3">
              <Link href={"/app/arena/games/just-lift?path=quick" as Route} className={cn("block", focusRingClass)}>
                <Card flush interactive accent="red" className="min-h-[6.5rem]">
                  <div className="flex h-full flex-col justify-between p-4 sm:p-5">
                    <p className="font-mono text-lg font-bold uppercase tracking-[0.16em] text-fg">
                      Quick Play
                    </p>
                    <p className="mt-2 text-sm text-fg-muted">Select a movement and start.</p>
                  </div>
                </Card>
              </Link>
              <Link href={"/app/arena/games/just-lift?path=challenge" as Route} className={cn("block", focusRingClass)}>
                <Card flush interactive className="min-h-[6.5rem]">
                  <div className="flex h-full flex-col justify-between p-4 sm:p-5">
                    <p className="font-mono text-lg font-bold uppercase tracking-[0.16em] text-fg">
                      Challenge
                    </p>
                    <p className="mt-2 text-sm text-fg-muted">Use a predefined Vanta challenge.</p>
                  </div>
                </Card>
              </Link>
              <Link href={"/app/arena/games/just-lift?path=music" as Route} className={cn("block", focusRingClass)}>
                <Card flush interactive className="min-h-[6.5rem]">
                  <div className="flex h-full flex-col justify-between p-4 sm:p-5">
                    <p className="font-mono text-lg font-bold uppercase tracking-[0.16em] text-fg">
                      Music
                    </p>
                    <p className="mt-2 text-sm text-fg-muted">
                      Metronome and Music Bank rhythm workflow.
                    </p>
                  </div>
                </Card>
              </Link>
              {liveBeatHref ? (
                <Link href={liveBeatHref as Route} className={cn("block", focusRingClass)} data-testid="just-lift-live-beat">
                  <Card flush interactive className="min-h-[6.5rem]">
                    <div className="flex h-full flex-col justify-between p-4 sm:p-5">
                      <p className="font-mono text-lg font-bold uppercase tracking-[0.16em] text-fg">
                        Live Beat
                      </p>
                      <p className="mt-2 text-sm text-fg-muted">
                        Squats or jumps to the click with the camera. Practice only, beta.
                      </p>
                    </div>
                  </Card>
                </Link>
              ) : null}
            </section>
            <PersonalBestPanel records={records} />
          </>
        ) : null}

        {view === "quick" ? (
          <section className="space-y-5">
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                Movement
              </p>
              <div className="grid grid-cols-2 gap-2">
                {movements.map((movement) => (
                  <ChoiceButton
                    key={movement.exerciseType}
                    selected={exerciseType === movement.exerciseType}
                    label={movement.label}
                    onClick={() => setExerciseType(movement.exerciseType)}
                  />
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                Load
              </p>
              <div className="grid grid-cols-2 gap-2">
                {JUST_LIFT_LOAD_CLASSES.map((load) => (
                  <ChoiceButton
                    key={load}
                    selected={loadClass === load}
                    label={JUST_LIFT_LOAD_COPY[load].label}
                    detail={JUST_LIFT_LOAD_COPY[load].detail}
                    onClick={() => setLoadClass(load)}
                  />
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                Scoring
              </p>
              <div className="grid grid-cols-2 gap-2">
                {JUST_LIFT_OBJECTIVES.map((item) => (
                  <ChoiceButton
                    key={item}
                    selected={objective === item}
                    label={JUST_LIFT_OBJECTIVE_COPY[item].label}
                    detail={JUST_LIFT_OBJECTIVE_COPY[item].detail}
                    onClick={() => setObjective(item)}
                  />
                ))}
              </div>
            </div>
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={pending}
              onClick={() =>
                startAttempt({
                  path: "quick",
                  exerciseType,
                  objective,
                  loadClass,
                })
              }
            >
              {pending ? "Starting…" : "Start"}
            </Button>
          </section>
        ) : null}

        {view === "challenge" ? (
          <section className="space-y-3">
            {challenges.map((challenge) => (
              <Card key={challenge.id} flush>
                <div className="space-y-3 p-4 sm:p-5">
                  <div>
                    <p className="font-mono text-base font-semibold uppercase tracking-[0.1em] text-fg">
                      {challenge.name}
                    </p>
                    <p className="mt-1 text-sm text-fg-muted">{challenge.summary}</p>
                    {challenge.targetBpm ? (
                      <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                        {challenge.targetBpm} BPM · Rhythm
                      </p>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    className="w-full"
                    disabled={pending}
                    onClick={() =>
                      startAttempt({
                        path: "challenge",
                        challengeId: challenge.id,
                        loadClass,
                        objective: "rhythm",
                      })
                    }
                  >
                    {pending ? "Starting…" : "Start challenge"}
                  </Button>
                </div>
              </Card>
            ))}
            <div className="grid grid-cols-2 gap-2">
              {JUST_LIFT_LOAD_CLASSES.map((load) => (
                <ChoiceButton
                  key={load}
                  selected={loadClass === load}
                  label={JUST_LIFT_LOAD_COPY[load].label}
                  onClick={() => setLoadClass(load)}
                />
              ))}
            </div>
          </section>
        ) : null}

        {view === "music" ? (
          <section className="space-y-3">
            <Card flush>
              <div className="space-y-3 p-5">
                <p className="text-sm text-fg-muted">
                  Lock reps to a click or a Music Bank track. Save a metronome score, or capture a
                  scored lift to the beat.
                </p>
                <Link
                  href={"/app/metronome?from=arena" as Route}
                  className={linkButtonClasses({
                    variant: "primary",
                    fullWidth: true,
                    className: "justify-center",
                  })}
                >
                  Open Metronome
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  disabled={pending}
                  onClick={() =>
                    startAttempt({
                      path: "music",
                      objective: "rhythm",
                      loadClass: "bodyweight",
                    })
                  }
                >
                  {pending ? "Starting…" : "Capture a scored lift"}
                </Button>
              </div>
            </Card>
          </section>
        ) : null}

        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-4 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}

        {view !== "home" ? (
          <button
            type="button"
            className={cn("text-left text-xs uppercase tracking-[0.14em] text-fg-subtle", focusRingClass)}
            onClick={() => setPath("home")}
          >
            Back to Just Lift
          </button>
        ) : null}
      </main>
    </>
  );
}
