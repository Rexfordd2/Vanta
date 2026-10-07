"use client";

import { useCallback, useEffect, useState } from "react";
import { ArenaScoreChip } from "@/components/arena/arena-score-chip";
import { getArenaRoomDisplayAction } from "@/app/app/arena-party-actions";
import {
  ARENA_ROOM_POLL_MS,
  arenaRoomFormatCopy,
  type ArenaRoomDisplayView,
} from "@/lib/arena/party-ui";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { ArenaRecordBurst } from "@/components/arena/arena-record-burst";

export function ArenaRoomDisplayScreen({ roomId }: { roomId: string }) {
  const [view, setView] = useState<ArenaRoomDisplayView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const loaded = await getArenaRoomDisplayAction(roomId);
    if (!loaded.ok) {
      setError(loaded.error);
      return;
    }
    setError(null);
    setView(loaded.view);
  }, [roomId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, ARENA_ROOM_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<ReturnType<typeof getSupabaseBrowserClient>["channel"]> | null =
      null;
    try {
      const client = getSupabaseBrowserClient();
      channel = client
        .channel(`arena_display_${roomId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "arena_rooms", filter: `id=eq.${roomId}` },
          () => {
            if (!cancelled) void refresh();
          }
        )
        .subscribe();
    } catch {
      // Optional Realtime. Polling remains the source of truth.
    }
    return () => {
      cancelled = true;
      if (channel) {
        try {
          void getSupabaseBrowserClient().removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [refresh, roomId]);

  const format = view ? arenaRoomFormatCopy(view.format).label : null;
  const complete = view?.status === "complete";

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto overflow-x-hidden bg-canvas text-fg">
      <div className="flex min-h-full flex-col gap-6 px-5 py-6 sm:px-10 sm:py-8 lg:px-16 lg:py-12">
        {error ? (
          <p className="font-mono text-sm uppercase tracking-[0.16em] text-signal-red">{error}</p>
        ) : null}
        {!view && !error ? (
          <p role="status" className="font-mono text-sm uppercase tracking-[0.16em] text-fg-subtle">
            Loading…
          </p>
        ) : null}
        {view ? (
          <>
            <ArenaRecordBurst
              kind="room"
              token={
                complete && view.winnerLabel
                  ? `winner:${view.winnerLabel}`
                  : view.recordNotification
                    ? `${view.recordNotification.label}:${view.recordNotification.score}`
                    : null
              }
            />
            <header className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <p className="font-mono text-sm uppercase tracking-[0.2em] text-fg-subtle">
                  Vanta Arena
                </p>
                <h1 className="mt-2 break-words font-mono text-4xl font-bold uppercase tracking-[0.12em] sm:text-6xl lg:text-7xl">
                  {view.game}
                </h1>
                <p className="mt-2 font-mono text-sm uppercase tracking-[0.16em] text-fg-muted">
                  {format}
                  {complete ? " · Final" : ""}
                </p>
              </div>
              {complete && view.winnerLabel ? (
                <div className="rounded-sm border border-edge/60 px-4 py-3 text-right">
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">
                    Winner
                  </p>
                  <p className="mt-1 font-mono text-2xl uppercase tracking-[0.1em]">
                    {view.winnerLabel}
                  </p>
                </div>
              ) : view.recordNotification ? (
                <div className="rounded-sm border border-edge/60 px-4 py-3 text-right">
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">
                    New room record
                  </p>
                  <p className="mt-1 font-mono text-lg uppercase tracking-[0.1em]">
                    {view.recordNotification.label}
                  </p>
                  <div className="mt-2 flex justify-end">
                    <ArenaScoreChip
                      score={view.recordNotification.score}
                      gameSlug={view.gameSlug}
                      size="sm"
                    />
                  </div>
                </div>
              ) : null}
            </header>

            <section className="grid flex-1 grid-cols-1 gap-8 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="rounded-sm border border-edge/60 bg-depth/40 p-5 sm:p-8">
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                  {complete ? "Winner" : "Current athlete"}
                </p>
                <p className="mt-4 font-mono text-5xl font-bold uppercase tracking-[0.1em] lg:text-6xl">
                  {complete
                    ? (view.winnerLabel ?? view.currentAthlete ?? "—")
                    : (view.currentAthlete ?? "Waiting")}
                </p>
                <div className="mt-8">
                  <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                    {complete ? "Winning score" : "Current score"}
                  </p>
                  {view.currentScore != null ||
                  (complete && view.leaderboard[0]?.score != null) ? (
                    <div className="mt-3">
                      <ArenaScoreChip
                        score={
                          complete
                            ? (view.leaderboard[0]?.score ?? view.currentScore ?? 0)
                            : (view.currentScore as number)
                        }
                        gameSlug={view.gameSlug}
                        size="lg"
                      />
                    </div>
                  ) : (
                    <p className="mt-3 font-mono text-5xl text-fg-subtle">—</p>
                  )}
                </div>
                {complete ? null : (
                  <p className="mt-8 font-mono text-sm uppercase tracking-[0.16em] text-fg-muted">
                    Next athlete · {view.nextAthlete ?? "—"}
                  </p>
                )}
              </div>

              <div className="rounded-sm border border-edge/60 bg-depth/30 p-5 sm:p-8">
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                  Leaderboard
                </p>
                <ol className="mt-6 space-y-4">
                  {view.leaderboard.map((row) => (
                    <li
                      key={`${row.rank ?? "x"}-${row.label}`}
                      className="flex items-center justify-between gap-4"
                    >
                      <p className="font-mono text-2xl uppercase tracking-[0.08em]">
                        {row.rank ?? "DNF"} {row.label}
                      </p>
                      {row.score != null ? (
                        <ArenaScoreChip
                          score={row.score}
                          gameSlug={view.gameSlug}
                          size="sm"
                        />
                      ) : (
                        <span className="font-mono text-xl text-fg-subtle">DNF</span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
