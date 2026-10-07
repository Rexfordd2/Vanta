"use client";

import { useMemo, useState, useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, focusRingClass } from "@/components/ui/button";
import { formControlInputClasses } from "@/components/ui/form-field";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";
import { COPY } from "@/config/brand";
import { createArenaEventAction } from "@/app/app/arena-event-actions";
import { persistArenaEventCode } from "@/lib/arena/event-client";
import {
  ARENA_EVENT_DEFAULT_CAPACITY,
  ARENA_EVENT_DEFAULT_FINALISTS,
  ARENA_EVENT_FORMATS,
  arenaEventFormatCopy,
  defaultArenaEventWindowIso,
  isoToDatetimeLocal,
  datetimeLocalToIso,
  type ArenaEventFormat,
} from "@/lib/arena/event-ui";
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
import { listLiveArenaGamePack } from "@/lib/arena/game-pack";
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

function rulesForSlug(input: {
  gameSlug: ArenaPackSlug;
  exerciseType: string;
  objective: JustLiftObjective;
  loadClass: JustLiftLoadClass;
  optionId: string | null;
}) {
  if (input.gameSlug === "just-lift") {
    const meta = buildJustLiftArenaMeta({
      path: "quick",
      objective: input.objective,
      loadClass: input.loadClass,
      exerciseType: input.exerciseType,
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
  }
  const meta = buildArenaPackMeta({
    gameSlug: input.gameSlug,
    optionId: input.optionId,
  });
  return meta ? rulesFromPackMeta(meta) : null;
}

export function ArenaEventCreateScreen() {
  const router = useRouter();
  const games = listLiveArenaGamePack();
  const movements = listJustLiftArenaMovements();
  const windowIso = defaultArenaEventWindowIso();
  const [name, setName] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [startsAt, setStartsAt] = useState(isoToDatetimeLocal(windowIso.startsAt));
  const [endsAt, setEndsAt] = useState(isoToDatetimeLocal(windowIso.endsAt));
  const [format, setFormat] = useState<ArenaEventFormat>("open_leaderboard");
  const [selectedGames, setSelectedGames] = useState<ArenaPackSlug[]>(["just-lift"]);
  const [exerciseType, setExerciseType] = useState(movements[0]?.exerciseType ?? "squat");
  const [objective, setObjective] = useState<JustLiftObjective>("rhythm");
  const [loadClass, setLoadClass] = useState<JustLiftLoadClass>("bodyweight");
  const [optionByGame, setOptionByGame] = useState<Record<string, string>>({});
  const [capacity, setCapacity] = useState(String(ARENA_EVENT_DEFAULT_CAPACITY));
  const [finalistCount, setFinalistCount] = useState(String(ARENA_EVENT_DEFAULT_FINALISTS));
  const [genericDisplay, setGenericDisplay] = useState(false);
  const [sponsorLabel, setSponsorLabel] = useState("");
  const [venueAudioCues, setVenueAudioCues] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const selectedJustLift = selectedGames.includes("just-lift");

  const optionIdFor = useMemo(
    () => (slug: string) => {
      const game = games.find((row) => row.slug === slug);
      return optionByGame[slug] ?? game?.options[0]?.id ?? null;
    },
    [games, optionByGame]
  );

  return (
    <>
      <AthleteHeader
        title={COPY.arena.event.host}
        back={{ href: "/app/arena/event" as Route, label: "Event" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {COPY.arena.event.host}
          </h2>
          <p className="text-sm text-fg-muted">{COPY.arena.event.detail}</p>
          <p className="text-xs text-fg-subtle">{COPY.arena.event.noPrize}</p>
        </header>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Event
            </p>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={formControlInputClasses()}
              placeholder="Friday night Arena"
              maxLength={80}
            />
            <input
              value={locationLabel}
              onChange={(event) => setLocationLabel(event.target.value)}
              className={formControlInputClasses()}
              placeholder="Rented gym / school / facility"
              maxLength={80}
            />
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                Starts
              </span>
              <input
                type="datetime-local"
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
                className={formControlInputClasses()}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                Ends
              </span>
              <input
                type="datetime-local"
                value={endsAt}
                onChange={(event) => setEndsAt(event.target.value)}
                className={formControlInputClasses()}
              />
            </label>
          </div>
        </Card>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Format
            </p>
            <div className="grid grid-cols-1 gap-2">
              {ARENA_EVENT_FORMATS.map((value) => {
                const copy = arenaEventFormatCopy(value);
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
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                Capacity
              </span>
              <input
                type="number"
                min={2}
                max={48}
                value={capacity}
                onChange={(event) => setCapacity(event.target.value)}
                className={formControlInputClasses()}
              />
            </label>
            {format === "qualifier_final" ? (
              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                  Finalists
                </span>
                <input
                  type="number"
                  min={2}
                  max={8}
                  value={finalistCount}
                  onChange={(event) => setFinalistCount(event.target.value)}
                  className={formControlInputClasses()}
                />
              </label>
            ) : null}
          </div>
        </Card>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Games offered
            </p>
            <div className="grid grid-cols-2 gap-2">
              {games.map((game) => {
                const selected = selectedGames.includes(game.slug);
                return (
                  <ChoiceButton
                    key={game.slug}
                    selected={selected}
                    label={game.name}
                    onClick={() =>
                      setSelectedGames((current) =>
                        current.includes(game.slug)
                          ? current.filter((slug) => slug !== game.slug)
                          : [...current, game.slug]
                      )
                    }
                  />
                );
              })}
            </div>
            {selectedJustLift ? (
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
            {selectedGames
              .filter((slug) => slug !== "just-lift")
              .map((slug) => {
                const game = games.find((row) => row.slug === slug);
                if (!game?.options.length) return null;
                return (
                  <div key={slug} className="grid grid-cols-1 gap-2">
                    {game.options.map((option) => (
                      <ChoiceButton
                        key={option.id}
                        selected={optionIdFor(slug) === option.id}
                        label={`${game.name} · ${option.label}`}
                        detail={option.detail}
                        onClick={() =>
                          setOptionByGame((current) => ({ ...current, [slug]: option.id }))
                        }
                      />
                    ))}
                  </div>
                );
              })}
          </div>
        </Card>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Display
            </p>
            <ChoiceButton
              selected={genericDisplay}
              label="Generic display names"
              detail="School / privacy mode. Athletes show as Athlete 1, Athlete 2."
              onClick={() => setGenericDisplay((value) => !value)}
            />
            <ChoiceButton
              selected={venueAudioCues}
              label="Gameplay audio cues"
              detail="Off by default so a DJ and announcer can run the room."
              onClick={() => setVenueAudioCues((value) => !value)}
            />
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                Presented by (optional)
              </span>
              <input
                value={sponsorLabel}
                onChange={(event) => setSponsorLabel(event.target.value)}
                className={formControlInputClasses()}
                placeholder="Presented by…"
                maxLength={40}
              />
              <p className="text-xs text-fg-subtle">
                Host-supplied text on your event display. Not a Vanta-verified sponsor. No prize, purse,
                or billing.
              </p>
            </label>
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
              const startIso = datetimeLocalToIso(startsAt);
              const endIso = datetimeLocalToIso(endsAt);
              if (!startIso || !endIso) {
                setError("Set a valid event window.");
                return;
              }
              if (selectedGames.length === 0) {
                setError("Choose at least one game.");
                return;
              }
              const rulesByGame: Record<string, unknown> = {};
              for (const slug of selectedGames) {
                const rules = rulesForSlug({
                  gameSlug: slug,
                  exerciseType,
                  objective,
                  loadClass,
                  optionId: optionIdFor(slug),
                });
                if (!rules) {
                  setError("Choose a live Arena game.");
                  return;
                }
                rulesByGame[slug] = rules;
              }
              const created = await createArenaEventAction({
                name,
                locationLabel,
                startsAt: startIso,
                endsAt: endIso,
                format,
                games: selectedGames,
                rulesByGame,
                capacity: Number(capacity),
                finalistCount: Number(finalistCount),
                genericDisplay,
                sponsorLabel,
                venueAudioCues,
              });
              if (!created.ok) {
                setError(created.error);
                return;
              }
              persistArenaEventCode(created.eventId, created.issued);
              router.push(`/app/arena/event/${created.eventId}` as Route);
            })
          }
        >
          {pending ? "Creating…" : "Create event"}
        </Button>
        {error ? <p className="text-sm text-signal-red">{error}</p> : null}
      </main>
    </>
  );
}
