"use client";

import { useCallback, useEffect, useState } from "react";
import { ScoreChip } from "@/components/ui/score-chip";
import { getArenaEventDisplayAction } from "@/app/app/arena-event-actions";
import {
  ARENA_EVENT_POLL_MS,
  venueAudioCueCopy,
  type ArenaEventDisplayView,
} from "@/lib/arena/event-ui";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { ArenaRecordBurst } from "@/components/arena/arena-record-burst";

export function ArenaEventDisplayScreen({ eventId }: { eventId: string }) {
  const [view, setView] = useState<ArenaEventDisplayView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const loaded = await getArenaEventDisplayAction(eventId);
    if (!loaded.ok) {
      setError(loaded.error);
      return;
    }
    setError(null);
    setView(loaded.view);
  }, [eventId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, ARENA_EVENT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<ReturnType<typeof getSupabaseBrowserClient>["channel"]> | null =
      null;
    try {
      const client = getSupabaseBrowserClient();
      channel = client
        .channel(`arena_event_display_${eventId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "arena_events", filter: `id=eq.${eventId}` },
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
  }, [eventId, refresh]);

  const audio = view ? venueAudioCueCopy(view.venueAudioCues) : null;
  const complete = view?.status === "complete";
  const podium = view?.leaderboard.filter((row) => row.rank != null && row.rank <= 3) ?? [];
  const champion = podium.find((row) => row.rank === 1) ?? null;

  return (
    <div className="fixed inset-0 z-[80] overflow-hidden bg-canvas text-fg">
      <div className="flex h-full flex-col gap-6 px-10 py-8 lg:px-16 lg:py-12">
        {error ? (
          <p className="font-mono text-sm uppercase tracking-[0.16em] text-signal-red">{error}</p>
        ) : null}
        {view ? (
          <>
            <ArenaRecordBurst
              kind="event"
              token={
                view.recordNotification
                  ? `${view.recordNotification.label}:${view.recordNotification.score}`
                  : null
              }
            />
            <header className="flex items-end justify-between gap-6">
              <div>
                <p className="font-mono text-sm uppercase tracking-[0.2em] text-fg-subtle">
                  Vanta Arena · Event
                </p>
                <h1 className="mt-2 font-mono text-6xl font-bold uppercase tracking-[0.12em] lg:text-7xl">
                  {view.eventName}
                </h1>
                <p className="mt-2 font-mono text-sm uppercase tracking-[0.16em] text-fg-muted">
                  {view.locationLabel} · {view.game} · {view.phaseLabel}
                </p>
              </div>
              <div className="space-y-3 text-right">
                {view.sponsorLabel ? (
                  <div className="rounded-sm border border-edge/60 px-4 py-3">
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">
                      Presented by
                    </p>
                    <p className="mt-1 font-mono text-lg uppercase tracking-[0.1em]">
                      {view.sponsorLabel}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-sm border border-dashed border-edge/40 px-4 py-3">
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">
                      Sponsor slot
                    </p>
                    <p className="mt-1 font-mono text-sm uppercase tracking-[0.1em] text-fg-subtle">
                      Optional
                    </p>
                  </div>
                )}
                {view.recordNotification ? (
                  <div className="rounded-sm border border-edge/60 px-4 py-3">
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">
                      Event record
                    </p>
                    <p className="mt-1 font-mono text-lg uppercase tracking-[0.1em]">
                      {view.recordNotification.label}
                    </p>
                    <div className="mt-2 flex justify-end">
                      <ScoreChip score={view.recordNotification.score} size="sm" />
                    </div>
                  </div>
                ) : null}
              </div>
            </header>

            <section className="grid flex-1 grid-cols-1 gap-8 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="rounded-sm border border-edge/60 bg-depth/40 p-8">
                {complete ? (
                  <>
                    <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                      Champion
                    </p>
                    <p className="mt-4 font-mono text-5xl font-bold uppercase tracking-[0.1em] lg:text-6xl">
                      {champion?.label ?? "—"}
                    </p>
                    {champion?.score != null ? (
                      <div className="mt-6">
                        <ScoreChip score={champion.score} size="lg" />
                      </div>
                    ) : null}
                    <div className="mt-8 space-y-2">
                      <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                        Podium
                      </p>
                      {podium.map((row) => (
                        <p
                          key={`${row.rank}-${row.label}`}
                          className="font-mono text-2xl uppercase tracking-[0.08em]"
                        >
                          {row.rank} {row.label}
                        </p>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                      Current competitor
                    </p>
                    <p className="mt-4 font-mono text-5xl font-bold uppercase tracking-[0.1em] lg:text-6xl">
                      {view.currentAthlete ?? "Waiting"}
                    </p>
                    <div className="mt-8">
                      <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-subtle">
                        Live score
                      </p>
                      {view.currentScore != null ? (
                        <div className="mt-3">
                          <ScoreChip score={view.currentScore} size="lg" />
                        </div>
                      ) : (
                        <p className="mt-3 font-mono text-5xl text-fg-subtle">—</p>
                      )}
                    </div>
                    <p className="mt-8 font-mono text-sm uppercase tracking-[0.16em] text-fg-muted">
                      Up next · {view.nextAthlete ?? "—"}
                    </p>
                  </>
                )}
              </div>

              <div className="rounded-sm border border-edge/60 bg-depth/30 p-8">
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
                        {row.rank ?? "—"} {row.label}
                      </p>
                      {row.score != null ? (
                        <ScoreChip score={row.score} size="sm" />
                      ) : (
                        <span className="font-mono text-xl text-fg-subtle">—</span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            </section>

            {audio ? (
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                {audio.label} · {audio.detail}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
