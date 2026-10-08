"use client";

import { useEffect, useState } from "react";
import type { Route } from "next";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { COPY } from "@/config/brand";
import {
  getArenaSeasonViewAction,
  type ArenaSeasonView,
} from "@/app/app/arena-season-actions";

export function ArenaSeasonScreen() {
  const [view, setView] = useState<ArenaSeasonView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"individuals" | "crews">("individuals");

  useEffect(() => {
    void getArenaSeasonViewAction().then((loaded) => {
      if (!loaded.ok) {
        setError(loaded.error);
        return;
      }
      setView(loaded.view);
    });
  }, []);

  return (
    <>
      <AthleteHeader
        title={COPY.arena.season.title}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {view?.name ?? COPY.arena.season.title}
          </h2>
          <p className="text-sm text-fg-muted">{COPY.arena.season.detail}</p>
          {view ? (
            <p className="text-xs text-fg-subtle">
              {view.startsAt.slice(0, 10)} – {view.endsAt.slice(0, 10)} · {view.eligibleGames.join(" · ")}
            </p>
          ) : null}
          {view ? <p className="text-xs text-fg-subtle">{view.fairnessDetail}</p> : null}
        </header>

        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={`rounded-sm border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] ${
              tab === "individuals"
                ? "border-signal-red/70 bg-signal-red/10 text-fg"
                : "border-edge/70 text-fg-muted"
            }`}
            onClick={() => setTab("individuals")}
          >
            Individuals
          </button>
          <button
            type="button"
            className={`rounded-sm border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] ${
              tab === "crews"
                ? "border-signal-red/70 bg-signal-red/10 text-fg"
                : "border-edge/70 text-fg-muted"
            }`}
            onClick={() => setTab("crews")}
          >
            Crews
          </button>
        </div>

        {view && tab === "individuals" ? (
          view.individuals.length === 0 ? (
            <EmptyState compact title="Compete this season. Wins and finishes start the board." />
          ) : (
            <Card flush>
              <ol className="space-y-2 p-5">
                {view.individuals.map((row) => (
                  <li key={row.competitorKey} className="flex items-center justify-between gap-3">
                    <p className="text-sm text-fg">
                      {row.rank}. {row.label}
                      {row.isYou ? " · you" : ""}
                      {row.crewName ? ` · ${row.crewName}` : ""}
                    </p>
                    <span className="font-mono text-sm tabular-nums text-fg">
                      {row.points} · {row.wins}W
                    </span>
                  </li>
                ))}
              </ol>
            </Card>
          )
        ) : null}

        {view && tab === "crews" ? (
          view.crews.length === 0 ? (
            <EmptyState compact title="Crews rank when two members score in real competition." />
          ) : (
            <Card flush>
              <ol className="space-y-2 p-5">
                {view.crews.map((row) => (
                  <li key={row.crewId} className="flex items-center justify-between gap-3">
                    <p className="text-sm text-fg">
                      {row.rank}. {row.name}
                      {row.isYours ? " · your crew" : ""}
                    </p>
                    <span className="font-mono text-sm tabular-nums text-fg">
                      {Math.round(row.score)}
                    </span>
                  </li>
                ))}
              </ol>
            </Card>
          )
        ) : null}

        {view ? (
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                Achievements
              </p>
              <ul className="space-y-2">
                {view.achievements.map((row) => (
                  <li key={row.type} className="text-sm">
                    <p className={row.earned ? "text-fg" : "text-fg-subtle"}>
                      {row.earned ? "Earned · " : ""}
                      {row.title}
                    </p>
                    <p className="text-xs text-fg-subtle">{row.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        ) : null}
      </main>
    </>
  );
}
