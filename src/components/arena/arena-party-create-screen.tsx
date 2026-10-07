"use client";

import { useMemo, useState, useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, focusRingClass } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";
import { COPY } from "@/config/brand";
import { createArenaPartyAction } from "@/app/app/arena-party-actions";
import { persistArenaRoomCode } from "@/lib/arena/party-client";
import { track } from "@/lib/analytics";
import {
  ARENA_ROOM_FORMATS,
  arenaRoomFormatCopy,
  type ArenaRoomFormat,
} from "@/lib/arena/party-ui";
import {
  JUST_LIFT_LOAD_CLASSES,
  JUST_LIFT_LOAD_COPY,
  JUST_LIFT_OBJECTIVE_COPY,
  JUST_LIFT_OBJECTIVES,
  JUST_LIFT_SAFETY_COPY,
  buildJustLiftArenaMeta,
  listJustLiftArenaMovements,
  type JustLiftLoadClass,
  type JustLiftObjective,
} from "@/lib/arena/just-lift";
import { listArenaPartyGames } from "@/lib/arena/game-pack";
import { buildArenaPackMeta, rulesFromPackMeta } from "@/lib/arena/pack-attempt";
import type { ArenaPackSlug } from "@/lib/arena/game-definition";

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

export function ArenaPartyCreateScreen() {
  const router = useRouter();
  const games = listArenaPartyGames();
  const movements = listJustLiftArenaMovements();
  const [format, setFormat] = useState<ArenaRoomFormat>("score_attack");
  const [gameSlug, setGameSlug] = useState<ArenaPackSlug>("react");
  const [exerciseType, setExerciseType] = useState(movements[0]?.exerciseType ?? "squat");
  const [objective, setObjective] = useState<JustLiftObjective>("rhythm");
  const [loadClass, setLoadClass] = useState<JustLiftLoadClass>("bodyweight");
  const selectedGame = games.find((game) => game.slug === gameSlug) ?? games[0];
  const [optionId, setOptionId] = useState(selectedGame?.options[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const selectedOption = useMemo(
    () =>
      selectedGame?.options.find((row) => row.id === optionId) ??
      selectedGame?.options[0] ??
      null,
    [selectedGame, optionId]
  );

  return (
    <>
      <AthleteHeader
        title={COPY.arena.playTogether.title}
        back={{ href: "/app/arena/challenge" as Route, label: "Challenge" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h1 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {COPY.arena.playTogether.title}
          </h1>
          <p className="text-sm text-fg-muted">{COPY.arena.playTogether.detail}</p>
        </header>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Format
            </p>
            <div className="grid grid-cols-1 gap-2">
              {ARENA_ROOM_FORMATS.map((value) => {
                const copy = arenaRoomFormatCopy(value);
                return (
                  <ChoiceButton
                    key={value}
                    selected={format === value}
                    label={copy.label}
                    detail={copy.detail}
                    onClick={() => setFormat(value)}
                  />
                );
              })}
            </div>
          </div>
        </Card>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Game
            </p>
            <div className="grid grid-cols-2 gap-2">
              {games.map((game) => (
                <ChoiceButton
                  key={game.slug}
                  selected={gameSlug === game.slug}
                  label={game.name}
                  onClick={() => {
                    setGameSlug(game.slug);
                    setOptionId(game.options[0]?.id ?? "");
                  }}
                />
              ))}
            </div>
            {gameSlug === "just-lift" ? (
              <>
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
                <div className="grid grid-cols-2 gap-2">
                  {JUST_LIFT_OBJECTIVES.filter((value) => value !== "velocity").map((value) => (
                    <ChoiceButton
                      key={value}
                      selected={objective === value}
                      label={JUST_LIFT_OBJECTIVE_COPY[value].label}
                      detail={JUST_LIFT_OBJECTIVE_COPY[value].detail}
                      onClick={() => setObjective(value)}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {JUST_LIFT_LOAD_CLASSES.map((value) => (
                    <ChoiceButton
                      key={value}
                      selected={loadClass === value}
                      label={JUST_LIFT_LOAD_COPY[value].label}
                      detail={JUST_LIFT_LOAD_COPY[value].detail}
                      onClick={() => setLoadClass(value)}
                    />
                  ))}
                </div>
                <p className="text-xs text-fg-subtle">{JUST_LIFT_SAFETY_COPY}</p>
              </>
            ) : null}
            {gameSlug !== "just-lift" && selectedGame?.options.length ? (
              <div className="grid grid-cols-1 gap-2">
                {selectedGame.options.map((option) => (
                  <ChoiceButton
                    key={option.id}
                    selected={selectedOption?.id === option.id}
                    label={option.label}
                    detail={option.detail}
                    onClick={() => setOptionId(option.id)}
                  />
                ))}
              </div>
            ) : null}
            {gameSlug !== "just-lift" && selectedGame ? (
              <p className="text-xs text-fg-subtle">{selectedGame.safetyConstraints[0]}</p>
            ) : null}
          </div>
        </Card>

        <Button
          type="button"
          variant="primary"
          className="w-full"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const rules =
                gameSlug === "just-lift"
                  ? (() => {
                      const meta = buildJustLiftArenaMeta({
                        path: "quick",
                        objective,
                        loadClass,
                        exerciseType,
                      });
                      return {
                        gameSlug: meta.gameSlug,
                        path: meta.path,
                        objective: meta.objective,
                        loadClass: meta.loadClass,
                        exerciseType: meta.exerciseType,
                        optionId: null,
                        targetBpm: meta.targetBpm,
                        challengeId: meta.challengeId,
                        comparableKey: meta.comparableKey,
                      };
                    })()
                  : (() => {
                      const meta = buildArenaPackMeta({
                        gameSlug,
                        optionId: selectedOption?.id ?? null,
                      });
                      return meta ? rulesFromPackMeta(meta) : null;
                    })();
              if (!rules) {
                setError("Choose a live Arena game.");
                return;
              }
              const created = await createArenaPartyAction({
                format,
                rules,
              });
              if (!created.ok) {
                setError(created.error);
                return;
              }
              persistArenaRoomCode(created.roomId, created.issued);
              track("arena_party_created", { gameSlug });
              router.push(`/app/arena/room/${created.roomId}` as Route);
            })
          }
        >
          {pending ? "Creating…" : "Create room"}
        </Button>
        {error ? <p className="text-sm text-signal-red">{error}</p> : null}
      </main>
    </>
  );
}
