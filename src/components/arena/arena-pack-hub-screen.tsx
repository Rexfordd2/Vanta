"use client";

import { useMemo, useState, useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import Link from "next/link";
import { Button, focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { ScoreChip } from "@/components/ui/score-chip";
import { EmptyState } from "@/components/ui/empty-state";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";
import { startArenaPackAttemptAction } from "@/app/app/arena-pack-actions";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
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

export function ArenaPackHubScreen({
  gameSlug,
  records,
  blockedMessage = null,
  liveBeatHref = null,
  bodyInputAvailable = false,
}: {
  gameSlug: ArenaPackSlug;
  records: { label: string; score: number; comparableKey: string }[];
  /** Set when this athlete may not play (adults-only beta). */
  blockedMessage?: string | null;
  /** Live Beat practice link (Beat Drop, adults, live movement games on). */
  liveBeatHref?: string | null;
  /** React only: offer Body input (adults, switches on). Tap stays the default. */
  bodyInputAvailable?: boolean;
}) {
  const router = useRouter();
  const game = getArenaGameDefinition(gameSlug);
  const [optionId, setOptionId] = useState(game?.options[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState<"tap" | "body">("tap");
  const body = bodyInputAvailable && gameSlug === "react" && input === "body";
  const [pending, startTransition] = useTransition();
  const selected = useMemo(
    () => game?.options.find((row) => row.id === optionId) ?? game?.options[0] ?? null,
    [game, optionId]
  );

  if (!game) {
    return (
      <>
        <AthleteHeader title="Arena" back={{ href: "/app/arena" as Route, label: "Arena" }} />
        <main className={athleteMainStack()}>
          <EmptyState compact title="This game is not live." />
        </main>
      </>
    );
  }

  return (
    <>
      <AthleteHeader
        title={game.name}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {game.name}
          </h2>
          <p className="text-sm text-fg-muted">{game.description}</p>
          <p className="text-sm text-fg-subtle">{game.instructions}</p>
        </header>

        {bodyInputAvailable && gameSlug === "react" ? (
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">Input</p>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Input">
                <ChoiceButton
                  selected={input === "tap"}
                  label="Tap"
                  detail="Tap the screen when it lights up. Ranked as before."
                  onClick={() => setInput("tap")}
                />
                <ChoiceButton
                  selected={input === "body"}
                  label="Body"
                  detail="Step left, step right or jump on the cue. Live camera, adults-only beta, practice only."
                  onClick={() => setInput("body")}
                />
              </div>
              {body ? (
                <p className="text-xs text-fg-subtle">
                  Body times are camera-estimated and kept on their own practice board, apart from tap scores.
                  Clear a space about two steps wide with nothing overhead before you start.
                </p>
              ) : null}
            </div>
          </Card>
        ) : null}

        {game.options.length > 0 ? (
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                Movement
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {game.options.map((option) => (
                  <ChoiceButton
                    key={option.id}
                    selected={selected?.id === option.id}
                    label={option.label}
                    detail={option.proxy ? `${option.detail} Proxy scoring.` : option.detail}
                    onClick={() => setOptionId(option.id)}
                  />
                ))}
              </div>
            </div>
          </Card>
        ) : null}

        <Card flush>
          <div className="space-y-2 p-5">
            {game.safetyConstraints.map((line) => (
              <p key={line} className="text-xs text-fg-subtle">
                {line}
              </p>
            ))}
            {game.honestLimitations.map((line) => (
              <p key={line} className="text-xs text-fg-subtle">
                {line}
              </p>
            ))}
            {game.hardwareAdapters.length > 0 ? (
              <p className="text-xs text-fg-subtle">
                Future hardware ({game.hardwareAdapters.map((row) => row.label).join(", ")}) can
                fill extra metrics without rewriting this game. None of it is live.
              </p>
            ) : null}
          </div>
        </Card>

        {blockedMessage ? (
          <Card flush>
            <p className="p-5 text-sm text-fg-muted">{blockedMessage}</p>
          </Card>
        ) : (
        <Button
          type="button"
          variant="primary"
          className="w-full"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const created = await startArenaPackAttemptAction(
                body
                  ? { gameSlug: "move-on-cue", optionId: null }
                  : { gameSlug, optionId: selected?.id ?? null }
              );
              if (!created.ok) {
                setError(created.error);
                return;
              }
              router.push(created.playHref as Route);
            })
          }
        >
          {pending ? "Starting…" : body ? "Start with body" : "Start"}
        </Button>
        )}
        {error ? <p className="text-sm text-signal-red">{error}</p> : null}
        {liveBeatHref ? (
          <Link
            href={liveBeatHref as Route}
            className={linkButtonClasses({ variant: "secondary", fullWidth: true, className: "justify-center" })}
          >
            Live Beat practice (camera, beta)
          </Link>
        ) : null}

        {bodyInputAvailable && gameSlug === "react" ? (
          <Link
            href={"/app/arena/games/move-on-cue" as Route}
            className={linkButtonClasses({ variant: "ghost", fullWidth: true, className: "justify-center" })}
          >
            Body practice results
          </Link>
        ) : null}

        <section className="space-y-3">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
            {bodyInputAvailable && gameSlug === "react" ? "Personal best · tap" : "Personal best"}
          </h2>
          {records.length === 0 ? (
            <EmptyState compact title="Your first score starts the board." />
          ) : (
            <Card flush>
              <ul className="space-y-2 p-4 sm:p-5">
                {records.slice(0, 4).map((record) => (
                  <li
                    key={record.comparableKey}
                    className="flex items-center justify-between gap-3"
                  >
                    <p className="min-w-0 truncate text-sm text-fg-muted">{record.label}</p>
                    {gameSlug === "react" || gameSlug === "move-on-cue" ? (
                      <p className="font-mono text-sm tabular-nums text-fg">
                        {Math.max(0, Math.round(1_000 - record.score))} ms
                      </p>
                    ) : gameSlug === "collapse-runner" ? (
                      <p className="font-mono text-sm tabular-nums text-fg">
                        {Math.round(record.score)} pts
                      </p>
                    ) : (
                      <ScoreChip score={record.score} size="xs" />
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </main>
    </>
  );
}
