"use client";

import { useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { focusRingClass } from "@/components/ui/button";
import { COPY } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";
import type { ArenaRankingsSnapshot } from "@/app/app/arena-rankings-actions";
import {
  ARENA_RANKINGS_VIEWS,
  formatArenaRankingScore,
  type ArenaRankingBoard,
} from "@/lib/arena/rankings";
import type { ArenaRecordRow } from "@/lib/arena/records";

function viewLabel(view: (typeof ARENA_RANKINGS_VIEWS)[number]): string {
  if (view === "opponents") return COPY.arena.rankings.opponents;
  if (view === "event") return COPY.arena.rankings.event;
  return COPY.arena.rankings.records;
}

function BoardList({ boards, empty }: { boards: ArenaRankingBoard[]; empty: string }) {
  if (boards.length === 0) {
    return <EmptyState compact title={empty} />;
  }
  return (
    <div className="space-y-4">
      {boards.map((board) => (
        <Card
          key={`${board.scope}-${board.roomId ?? board.eventId ?? ""}-${board.comparableKey}`}
          flush
        >
          <div className="space-y-3 p-5">
            <div>
              <p className="font-mono text-sm font-semibold uppercase tracking-[0.12em] text-fg">
                {board.gameLabel}
              </p>
              <p className="mt-1 text-xs text-fg-subtle">{board.rulesLabel}</p>
            </div>
            <ol className="space-y-2">
              {board.entries.map((row, index) => (
                <li
                  key={`${row.label}-${row.rank ?? "x"}-${index}`}
                  className="flex items-center justify-between gap-3"
                >
                  <p className="min-w-0 text-sm text-fg">
                    {row.rank ?? "—"} {row.label}
                    {row.isYou ? " · you" : ""}
                  </p>
                  <span className="font-mono text-sm tabular-nums text-fg">
                    {formatArenaRankingScore(board.gameSlug, row.score)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      ))}
    </div>
  );
}

function RecordList({ title, rows, empty }: { title: string; rows: ArenaRecordRow[]; empty: string }) {
  if (rows.length === 0) {
    return (
      <section className="space-y-3" aria-label={title}>
        <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">{title}</h3>
        <EmptyState compact title={empty} />
      </section>
    );
  }
  return (
    <section className="space-y-3" aria-label={title}>
      <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">{title}</h3>
      <Card flush>
        <ul className="divide-y divide-edge/50">
          {rows.map((row, index) => {
            const body = (
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm uppercase tracking-[0.1em] text-fg">
                    {row.available ? row.gameLabel : row.laterLabel ?? row.gameLabel}
                  </p>
                  {row.available ? (
                    <p className="mt-0.5 text-xs text-fg-subtle">
                      {row.measurementLabel}
                      {row.holderLabel ? ` · ${row.holderLabel}` : ""}
                    </p>
                  ) : null}
                </div>
                <span className="font-mono text-sm tabular-nums text-fg">
                  {row.available ? row.scoreLabel : "—"}
                </span>
              </div>
            );
            if (!row.available || !row.href) {
              return <li key={`${row.scope}-${row.comparableKey}-${index}`}>{body}</li>;
            }
            return (
              <li key={`${row.scope}-${row.comparableKey}-${index}`}>
                <Link href={row.href} className={cn("block hover:bg-depth/70", focusRingClass)}>
                  {body}
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

function IdentityCard({ snapshot }: { snapshot: ArenaRankingsSnapshot }) {
  const { identity } = snapshot;
  return (
    <Card flush>
      <div className="flex items-center gap-4 p-5">
        {identity.avatarUrl ? (
          // Optional self-only HTTPS avatar. Remote host is athlete-controlled.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={identity.avatarUrl}
            alt=""
            width={56}
            height={56}
            className="h-14 w-14 rounded-sm object-cover"
          />
        ) : (
          <div
            className="flex h-14 w-14 items-center justify-center rounded-sm border border-edge/60 bg-depth/60 font-mono text-lg uppercase text-fg-muted"
            aria-hidden
          >
            {identity.label.slice(0, 1)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-mono text-lg font-semibold uppercase tracking-[0.12em] text-fg">
            {identity.label}
          </p>
          <p className="mt-1 text-xs text-fg-subtle">
            {identity.gamesPlayed} {COPY.arena.rankings.gamesPlayed}
            {" · "}
            {COPY.arena.rankings.identityRankLater}
          </p>
          {identity.keyRecords.length > 0 ? (
            <p className="mt-2 truncate text-xs text-fg-muted">
              {identity.keyRecords
                .map((row) => `${row.gameLabel} ${row.scoreLabel}`)
                .join(" · ")}
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

export function ArenaRankingsScreen({ snapshot }: { snapshot: ArenaRankingsSnapshot }) {
  const [view, setView] = useState<(typeof ARENA_RANKINGS_VIEWS)[number]>("opponents");

  return (
    <>
      <AthleteHeader
        title={COPY.arena.rankings.title}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <header className="animate-vanta-reveal space-y-2 pt-1">
          <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {COPY.arena.rankings.title}
          </h2>
          <p className="text-sm text-fg-muted">{COPY.arena.rankings.detail}</p>
          <p className="text-xs text-fg-subtle">{COPY.arena.rankings.noGlobal}</p>
        </header>

        <IdentityCard snapshot={snapshot} />

        <div
          role="tablist"
          aria-label={COPY.arena.rankings.title}
          className="grid grid-cols-3 gap-2"
        >
          {ARENA_RANKINGS_VIEWS.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={view === item}
              className={cn(
                "min-h-[2.75rem] rounded-sm border px-2 py-2 font-mono text-[10px] uppercase tracking-[0.1em]",
                "transition-colors duration-vanta ease-vanta",
                focusRingClass,
                view === item
                  ? "border-signal-red/70 bg-signal-red/10 text-fg"
                  : "border-edge/60 bg-depth/40 text-fg-muted"
              )}
              onClick={() => setView(item)}
            >
              {viewLabel(item)}
            </button>
          ))}
        </div>

        {view === "opponents" ? (
          <BoardList boards={snapshot.opponentBoards} empty={COPY.arena.rankings.opponentsEmpty} />
        ) : null}

        {view === "event" ? (
          snapshot.hasEventAssociation && snapshot.eventBoards.length > 0 ? (
            <BoardList boards={snapshot.eventBoards} empty={COPY.arena.rankings.eventEmpty} />
          ) : (
            <EmptyState
              compact
              title={COPY.arena.rankings.eventEmpty}
              description={COPY.arena.rankings.eventLater}
            />
          )
        ) : null}

        {view === "records" ? (
          <div className="space-y-6">
            <RecordList
              title={COPY.arena.rankings.personalBest}
              rows={snapshot.personalRecords}
              empty={COPY.arena.rankings.recordsEmpty}
            />
            <RecordList
              title={COPY.arena.rankings.roomRecord}
              rows={snapshot.roomRecords}
              empty={COPY.arena.rankings.roomEmpty}
            />
            <RecordList
              title={COPY.arena.rankings.eventRecord}
              rows={snapshot.eventRecords}
              empty={COPY.arena.rankings.eventLater}
            />
            <RecordList
              title={COPY.arena.rankings.venueRecord}
              rows={[snapshot.venueRecord]}
              empty={COPY.arena.rankings.venueLater}
            />
          </div>
        ) : null}
      </main>
    </>
  );
}
