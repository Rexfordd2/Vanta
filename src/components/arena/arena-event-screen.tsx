"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { ScoreChip } from "@/components/ui/score-chip";
import { formControlInputClasses } from "@/components/ui/form-field";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { ArenaQrCode } from "@/components/arena/arena-qr-code";
import { ArenaRecordBurst } from "@/components/arena/arena-record-burst";
import { COPY } from "@/config/brand";
import { startArenaAttemptFromRulesAction } from "@/app/app/arena-pack-actions";
import {
  advanceArenaEventFinalistsAction,
  cancelArenaEventAction,
  closeArenaEventGameAction,
  endArenaEventAction,
  flagArenaEventAttemptAction,
  getArenaEventViewAction,
  leaveArenaEventAction,
  rotateArenaEventCodeAction,
  setArenaEventAudioAction,
  startArenaEventGameAction,
  type ArenaEventShare,
  type ArenaEventView,
} from "@/app/app/arena-event-actions";
import { persistArenaEventCode, readArenaEventCode } from "@/lib/arena/event-client";
import { ARENA_EVENT_POLL_MS, arenaEventGameLabel } from "@/lib/arena/event-ui";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

function statusCopy(view: ArenaEventView): string {
  if (view.isComplete) return "Final result";
  if (view.status === "final") return "Final";
  if (view.status === "live") return "Live";
  if (view.status === "cancelled") return "Cancelled";
  return "Lobby";
}

async function shareResult(text: string): Promise<string> {
  try {
    if (navigator.share) {
      await navigator.share({ title: "Vanta Arena", text });
      return "Shared.";
    }
    await navigator.clipboard.writeText(text);
    return "Copied result card.";
  } catch {
    return "Could not share.";
  }
}

export function ArenaEventScreen({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [view, setView] = useState<ArenaEventView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [issued, setIssued] = useState<ArenaEventShare | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const [selectedGame, setSelectedGame] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    const loaded = await getArenaEventViewAction(eventId);
    if (!loaded.ok) {
      setError(loaded.error);
      return;
    }
    setError(null);
    setView(loaded.view);
    setSelectedGame((current) => current ?? loaded.view.gamesOffered[0] ?? null);
  }, [eventId]);

  useEffect(() => {
    setIssued(readArenaEventCode(eventId));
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
        .channel(`arena_event_${eventId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "arena_events", filter: `id=eq.${eventId}` },
          () => {
            if (!cancelled) void refresh();
          }
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "arena_event_members",
            filter: `event_id=eq.${eventId}`,
          },
          () => {
            if (!cancelled) void refresh();
          }
        )
        .subscribe();
    } catch {
      // Realtime is optional. Polling keeps the event honest.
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

  return (
    <>
      <AthleteHeader
        title={COPY.arena.event.title}
        back={{ href: "/app/arena/event" as Route, label: "Event" }}
      />
      <main className={athleteMainStack()}>
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {!view && !error ? (
          <Card flush>
            <p role="status" className="p-5 text-sm text-fg-muted">
              Loading event…
            </p>
          </Card>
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
            <Card flush accent="red">
              <div className="space-y-3 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {statusCopy(view)} · {view.phaseLabel}
                </p>
                <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.12em] text-fg">
                  {view.name}
                </h2>
                <p className="text-sm text-fg-muted">{view.locationLabel}</p>
                <p className="text-sm text-fg-subtle">
                  {view.gameLabel} · {view.formatLabel}
                </p>
                <p className="text-xs text-fg-subtle">{view.formatDetail}</p>
                <p className="text-xs text-fg-subtle">
                  {view.rulesLabel} · {view.measurementLabel}
                </p>
                <p className="text-xs text-fg-subtle">{COPY.arena.event.noPrize}</p>
              </div>
            </Card>

            {view.isComplete ? (
              <Card flush accent="red">
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-signal-red">
                    Champion
                  </p>
                  <p className="font-mono text-3xl font-bold uppercase tracking-[0.1em] text-fg">
                    {view.champion?.label ?? "No champion"}
                  </p>
                  {view.champion?.score != null ? (
                    <ScoreChip score={view.champion.score} size="sm" />
                  ) : null}
                  <div className="space-y-2">
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                      Podium
                    </p>
                    {view.podium.map((row) => (
                      <p key={`${row.rank}-${row.label}`} className="text-sm text-fg">
                        {row.rank}. {row.label}
                        {row.isYou ? " · you" : ""}
                      </p>
                    ))}
                  </div>
                  {view.yourRank != null ? (
                    <p className="text-sm text-fg-muted">
                      You · {view.yourRank}
                      {view.yourScore != null ? ` · ${view.yourScore}` : ""}
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    onClick={() =>
                      void shareResult(view.resultShareText).then((message) => setNote(message))
                    }
                  >
                    Share result card
                  </Button>
                </div>
              </Card>
            ) : null}

            {view.isHost && view.status === "lobby" ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Event code
                  </p>
                  {issued ? (
                    <>
                      <p className="font-mono text-4xl font-bold tracking-[0.18em] text-fg">
                        {issued.shortCode}
                      </p>
                      <ArenaQrCode matrix={issued.qr} label="Scan to join this Arena event" />
                      <p className="break-all text-xs text-fg-subtle">{issued.shareUrl}</p>
                    </>
                  ) : (
                    <p className="text-sm text-fg-muted">
                      Refresh the code if this device lost the lobby card.
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        const rotated = await rotateArenaEventCodeAction(eventId);
                        if (!rotated.ok) {
                          setNote(rotated.error);
                          return;
                        }
                        persistArenaEventCode(eventId, rotated.issued);
                        setIssued(rotated.issued);
                      })
                    }
                  >
                    {pending ? "Updating…" : issued ? "Refresh code" : "Show join code"}
                  </Button>
                </div>
              </Card>
            ) : null}

            {!view.isHost && view.status === "lobby" ? (
              <Card flush>
                <div className="space-y-2 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-signal-green">
                    Joined
                  </p>
                  <p className="text-sm text-fg-muted">
                    You are athlete {view.yourSeedOrder ?? "—"}. Wait for the host to start.
                  </p>
                </div>
              </Card>
            ) : null}

            {view.isYouUp ? (
              <Card flush accent="red">
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-signal-red">
                    You&apos;re up
                  </p>
                  <p className="text-sm text-fg-muted">{view.rulesLabel}</p>
                  <Button
                    type="button"
                    variant="primary"
                    className="w-full"
                    disabled={pending || !view.play}
                    onClick={() =>
                      startTransition(async () => {
                        if (!view.play) return;
                        const created = await startArenaAttemptFromRulesAction({
                          gameSlug: view.play.gameSlug,
                          path: view.play.path,
                          optionId: view.play.optionId,
                          exerciseType: view.play.exerciseType,
                          objective: view.play.objective,
                          loadClass: view.play.loadClass,
                          challengeId: view.play.challengeId,
                          targetBpm: view.play.targetBpm,
                          matchId: view.play.matchId,
                          eventId: view.play.eventId,
                        });
                        if (!created.ok) {
                          setNote(created.error);
                          return;
                        }
                        router.push(created.playHref as Route);
                      })
                    }
                  >
                    {pending ? "Starting…" : "Record attempt"}
                  </Button>
                </div>
              </Card>
            ) : null}

            {view.status !== "lobby" && !view.isYouUp && !view.isComplete ? (
              <Card flush>
                <div className="space-y-2 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Attempt queue
                  </p>
                  <p className="text-sm text-fg">
                    {view.currentLabel ?? "Athlete"} is up.
                    {view.nextLabel ? ` Next: ${view.nextLabel}.` : ""}
                  </p>
                </div>
              </Card>
            ) : null}

            <Card flush>
              <div className="space-y-3 p-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                  Participants
                </p>
                <ol className="space-y-2">
                  {view.members.map((member) => (
                    <li
                      key={`${member.seedOrder}-${member.athleteId}`}
                      className="flex items-center justify-between gap-3"
                    >
                      <p className="min-w-0 text-sm text-fg">
                        {member.seedOrder}. {member.label}
                        {member.isYou ? " · you" : ""}
                        {member.isUp ? " · up" : ""}
                        {member.isFinalist ? " · finalist" : ""}
                        {member.memberStatus === "disqualified" ? " · DQ" : ""}
                        {member.memberStatus === "flagged" ? " · flagged" : ""}
                      </p>
                      {member.score != null ? (
                        <ScoreChip score={member.score} size="xs" />
                      ) : (
                        <span className="font-mono text-xs text-fg-subtle">—</span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            </Card>

            {view.status !== "lobby" ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    {view.isComplete ? "Event leaderboard" : "Leaderboard"}
                  </p>
                  <ol className="space-y-2">
                    {view.leaderboard.map((row) => (
                      <li
                        key={`${row.seedOrder ?? row.label}-${row.rank ?? "x"}`}
                        className="flex items-center justify-between gap-3"
                      >
                        <p className="text-sm text-fg">
                          {row.rank ?? "—"} {row.label}
                          {row.isYou ? " · you" : ""}
                        </p>
                        {row.score != null ? (
                          <ScoreChip score={row.score} size="xs" />
                        ) : (
                          <span className="font-mono text-xs text-fg-subtle">—</span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </Card>
            ) : null}

            {view.isHost && !view.isComplete ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Host
                  </p>
                  <p className="text-xs text-fg-subtle">
                    Scores are canonical. Flag or disqualify with a reason. Hosts cannot rewrite
                    results.
                  </p>
                  {view.canStart || view.canStartFinal ? (
                    <>
                      {view.gamesOffered.length > 1 ? (
                        <div className="grid grid-cols-2 gap-2">
                          {view.gamesOffered.map((slug) => (
                            <Button
                              key={slug}
                              type="button"
                              variant={selectedGame === slug ? "primary" : "secondary"}
                              onClick={() => setSelectedGame(slug)}
                            >
                              {arenaEventGameLabel(slug)}
                            </Button>
                          ))}
                        </div>
                      ) : null}
                      <Button
                        type="button"
                        variant="primary"
                        className="w-full"
                        disabled={pending || !view.canStart}
                        onClick={() =>
                          startTransition(async () => {
                            const gameSlug = selectedGame ?? view.gamesOffered[0];
                            if (!gameSlug) return;
                            const started = await startArenaEventGameAction({
                              eventId,
                              gameSlug,
                            });
                            if (!started.ok) {
                              setNote(started.error);
                              return;
                            }
                            await refresh();
                          })
                        }
                      >
                        {pending
                          ? "Starting…"
                          : view.canStartFinal
                            ? "Start final"
                            : "Start game"}
                      </Button>
                    </>
                  ) : null}
                  {view.canCloseGame ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const closed = await closeArenaEventGameAction(eventId);
                          if (!closed.ok) {
                            setNote(closed.error);
                            return;
                          }
                          await refresh();
                        })
                      }
                    >
                      Close game
                    </Button>
                  ) : null}
                  {view.canAdvance ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const advanced = await advanceArenaEventFinalistsAction(eventId);
                          if (!advanced.ok) {
                            setNote(advanced.error);
                            return;
                          }
                          setNote(`Advanced ${advanced.count} finalists.`);
                          await refresh();
                        })
                      }
                    >
                      Advance finalists
                    </Button>
                  ) : null}
                  <div className="space-y-2">
                    <p className="text-xs text-fg-subtle">{view.venueAudioDetail}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const updated = await setArenaEventAudioAction({
                            eventId,
                            enabled: !view.venueAudioCues,
                          });
                          if (!updated.ok) {
                            setNote(updated.error);
                            return;
                          }
                          await refresh();
                        })
                      }
                    >
                      {view.venueAudioCues ? "Mute gameplay cues" : view.venueAudioLabel}
                    </Button>
                  </div>
                </div>
              </Card>
            ) : null}

            {view.isHost && view.status !== "lobby" && !view.isComplete ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Flag / disqualify
                  </p>
                  <input
                    value={flagReason}
                    onChange={(event) => setFlagReason(event.target.value)}
                    className={formControlInputClasses()}
                    placeholder="Reason (required, auditable)"
                    maxLength={240}
                  />
                  {view.members
                    .filter((member) => member.resultId)
                    .map((member) => (
                      <div key={member.resultId} className="flex flex-wrap gap-2">
                        <p className="w-full text-sm text-fg">{member.label}</p>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={pending || flagReason.trim().length < 3}
                          onClick={() =>
                            startTransition(async () => {
                              if (!member.resultId) return;
                              const flagged = await flagArenaEventAttemptAction({
                                eventId,
                                resultId: member.resultId,
                                kind: "flagged",
                                reason: flagReason,
                              });
                              if (!flagged.ok) {
                                setNote(flagged.error);
                                return;
                              }
                              setFlagReason("");
                              await refresh();
                            })
                          }
                        >
                          Flag
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending || flagReason.trim().length < 3}
                          onClick={() =>
                            startTransition(async () => {
                              if (!member.resultId) return;
                              const flagged = await flagArenaEventAttemptAction({
                                eventId,
                                resultId: member.resultId,
                                kind: "disqualified",
                                reason: flagReason,
                              });
                              if (!flagged.ok) {
                                setNote(flagged.error);
                                return;
                              }
                              setFlagReason("");
                              await refresh();
                            })
                          }
                        >
                          Disqualify
                        </Button>
                      </div>
                    ))}
                  {view.flags.length > 0 ? (
                    <ul className="space-y-1">
                      {view.flags.map((row) => (
                        <li key={`${row.kind}-${row.resultId}-${row.reason}`} className="text-xs text-fg-subtle">
                          {row.kind === "disqualified" ? "DQ" : "Flag"} · {row.athleteLabel} ·{" "}
                          {row.reason}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </Card>
            ) : null}

            {view.isHost ? (
              <Link
                href={`/app/arena/event/${eventId}/display` as Route}
                className={linkButtonClasses({
                  variant: "secondary",
                  fullWidth: true,
                  className: "justify-center",
                })}
              >
                Open event display
              </Link>
            ) : null}

            {view.isHost && view.canEnd && view.status !== "lobby" ? (
              <Button
                type="button"
                variant="primary"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const ended = await endArenaEventAction(eventId);
                    if (!ended.ok) {
                      setNote(ended.error);
                      return;
                    }
                    await refresh();
                  })
                }
              >
                End event
              </Button>
            ) : null}

            {view.isHost && view.status === "lobby" ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const closed = await cancelArenaEventAction(eventId);
                    if (!closed.ok) {
                      setNote(closed.error);
                      return;
                    }
                    router.push("/app/arena/event" as Route);
                  })
                }
              >
                Cancel event
              </Button>
            ) : null}

            {!view.isHost && view.status === "lobby" ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const left = await leaveArenaEventAction(eventId);
                    if (!left.ok) {
                      setNote(left.error);
                      return;
                    }
                    router.push("/app/arena/event" as Route);
                  })
                }
              >
                Leave
              </Button>
            ) : null}

            {note ? <p className="text-center text-xs text-fg-subtle">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
