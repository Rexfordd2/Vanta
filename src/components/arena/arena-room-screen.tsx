"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { ArenaScoreChip } from "@/components/arena/arena-score-chip";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { ArenaQrCode } from "@/components/arena/arena-qr-code";
import { startArenaAttemptFromRulesAction } from "@/app/app/arena-pack-actions";
import {
  cancelArenaPartyAction,
  getArenaRoomViewAction,
  hostCompleteArenaPartyAction,
  leaveArenaPartyAction,
  playAgainArenaPartyAction,
  resolveArenaRoomTurnAction,
  rotateArenaPartyCodeAction,
  startArenaPartyAction,
  type ArenaPartyShare,
  type ArenaRoomView,
} from "@/app/app/arena-party-actions";
import { persistArenaRoomCode, readArenaRoomCode } from "@/lib/arena/party-client";
import { ARENA_ROOM_POLL_MS, arenaMemberTurnCopy } from "@/lib/arena/party-ui";
import { ArenaRecordBurst } from "@/components/arena/arena-record-burst";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { track } from "@/lib/analytics";

function statusCopy(view: ArenaRoomView): string {
  if (view.isComplete) return "Final";
  if (view.status === "live") return "Live";
  if (view.status === "cancelled") return "Closed";
  return "Lobby";
}

function turnDeadlineCopy(deadlineAt: string | null): string | null {
  if (!deadlineAt) return null;
  const at = new Date(deadlineAt);
  if (Number.isNaN(at.getTime())) return null;
  return `Turn closes as No score at ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
}

function memberTurn(view: ArenaRoomView, member: ArenaRoomView["members"][number]) {
  return (
    member.turnCopy ??
    arenaMemberTurnCopy({
      isUp: member.isUp,
      hasScore: member.score != null,
      isComplete: view.isComplete,
      isNext: Boolean(view.nextLabel && view.nextLabel === member.label && !member.isUp),
    })
  );
}

export function ArenaRoomScreen({ roomId }: { roomId: string }) {
  const router = useRouter();
  const [view, setView] = useState<ArenaRoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [issued, setIssued] = useState<ArenaPartyShare | null>(null);
  const [pending, startTransition] = useTransition();
  const trackedScore = useRef<number | null>(null);
  const trackedComplete = useRef(false);
  const trackedJoin = useRef(false);

  const refresh = useCallback(async () => {
    const loaded = await getArenaRoomViewAction(roomId);
    if (!loaded.ok) {
      setError(loaded.error);
      return;
    }
    setError(null);
    setView(loaded.view);
  }, [roomId]);

  useEffect(() => {
    setIssued(readArenaRoomCode(roomId));
  }, [roomId]);

  const settled = view?.status === "complete" || view?.status === "cancelled";

  useEffect(() => {
    void refresh();
    if (settled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, ARENA_ROOM_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, settled]);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<ReturnType<typeof getSupabaseBrowserClient>["channel"]> | null =
      null;
    try {
      const client = getSupabaseBrowserClient();
      channel = client
        .channel(`arena_room_${roomId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "arena_rooms", filter: `id=eq.${roomId}` },
          () => {
            if (!cancelled) void refresh();
          }
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "arena_room_members",
            filter: `room_id=eq.${roomId}`,
          },
          () => {
            if (!cancelled) void refresh();
          }
        )
        .subscribe();
    } catch {
      // Realtime is optional. Polling keeps the room honest.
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

  useEffect(() => {
    if (!view) return;
    if (!view.isHost && view.status === "lobby" && !trackedJoin.current) {
      trackedJoin.current = true;
      track("arena_party_joined", { gameSlug: view.gameSlug });
    }
    if (view.yourScore != null && trackedScore.current !== view.yourScore) {
      trackedScore.current = view.yourScore;
      track("arena_party_attempt_completed", { gameSlug: view.gameSlug });
    }
    if (view.isComplete && !trackedComplete.current) {
      trackedComplete.current = true;
      track("arena_party_completed", { gameSlug: view.gameSlug });
    }
  }, [view]);

  return (
    <>
      <AthleteHeader
        title="Play together"
        back={{ href: "/app/arena" as Route, label: "Arena" }}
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
              Loading room…
            </p>
          </Card>
        ) : null}

        {view ? (
          <>
            <ArenaRecordBurst
              kind="room"
              token={
                view.recordNotification
                  ? `${view.recordNotification.label}:${view.recordNotification.score}`
                  : null
              }
            />
            <Card flush accent="red">
              <div className="space-y-3 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {statusCopy(view)}
                </p>
                <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.12em] text-fg">
                  {view.isHost && view.status === "lobby"
                    ? "Vanta Party"
                    : !view.isHost && view.status === "lobby"
                      ? "You're in"
                      : view.isComplete
                        ? "Final"
                        : view.gameLabel}
                </h2>
                <p className="text-sm text-fg-muted">
                  {view.gameLabel} · {view.formatLabel}
                </p>
                <p className="text-xs text-fg-subtle">{view.formatDetail}</p>
                <p className="text-xs text-fg-subtle">
                  {view.rulesLabel}
                  {" · "}
                  {view.measurementLabel}
                </p>
              </div>
            </Card>

            {view.isHost && view.status === "lobby" ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Room code
                  </p>
                  {issued ? (
                    <>
                      <p className="font-mono text-4xl font-bold tracking-[0.18em] text-fg">
                        {issued.shortCode}
                      </p>
                      <ArenaQrCode matrix={issued.qr} label="Scan to join this Arena room" />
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
                    className="w-full min-h-12"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        const rotated = await rotateArenaPartyCodeAction(roomId);
                        if (!rotated.ok) {
                          setNote(rotated.error);
                          return;
                        }
                        persistArenaRoomCode(roomId, rotated.issued);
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
                    Waiting for host
                  </p>
                  <p className="text-sm text-fg-muted">
                    {view.gameLabel}. {view.formatLabel}. Same rules for everyone.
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
                    className="w-full min-h-12"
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
                          roomId: view.play.roomId,
                        });
                        if (!created.ok) {
                          setNote(created.error);
                          return;
                        }
                        router.push(created.playHref as Route);
                      })
                    }
                  >
                    {pending ? "Starting…" : "Play now"}
                  </Button>
                  {view.canTakeNoScore ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full min-h-12"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const closed = await resolveArenaRoomTurnAction(roomId, "take_no_score");
                          if (!closed.ok) setNote(closed.error);
                          await refresh();
                        })
                      }
                    >
                      Take No Score
                    </Button>
                  ) : null}
                  {turnDeadlineCopy(view.turnDeadlineAt) ? (
                    <p className="text-xs text-fg-subtle">{turnDeadlineCopy(view.turnDeadlineAt)}</p>
                  ) : null}
                </div>
              </Card>
            ) : null}

            {view.status === "live" && !view.isYouUp && !view.isComplete ? (
              <Card flush>
                <div className="space-y-2 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Attempt order
                  </p>
                  <p className="text-sm text-fg">
                    {view.currentLabel ?? "Athlete"} is up.
                    {view.nextLabel ? ` Next: ${view.nextLabel}.` : ""}
                  </p>
                  {view.yourScore != null ? (
                    <p className="text-sm text-fg-muted">Your score is in. Watch the board.</p>
                  ) : (
                    <p className="text-sm text-fg-muted">Waiting.</p>
                  )}
                  {turnDeadlineCopy(view.turnDeadlineAt) ? (
                    <p className="text-xs text-fg-subtle">{turnDeadlineCopy(view.turnDeadlineAt)}</p>
                  ) : null}
                  {view.canHostSkip ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full min-h-12"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const skipped = await resolveArenaRoomTurnAction(roomId, "host_skip");
                          if (!skipped.ok) setNote(skipped.error);
                          await refresh();
                        })
                      }
                    >
                      Skip turn · No score
                    </Button>
                  ) : null}
                </div>
              </Card>
            ) : null}

            {view.isComplete && view.yourRank != null ? (
              <Card flush>
                <div className="space-y-2 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Your result
                  </p>
                  <p className="text-sm text-fg">
                    {view.yourRank === 1 ? "Winner" : `${view.yourRank} of ${view.members.length}`}
                    {view.yourScore != null ? ` · ${view.yourScore}` : " · DNF"}
                  </p>
                </div>
              </Card>
            ) : null}

            <Card flush>
              <div className="space-y-3 p-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                  Players
                </p>
                <ol className="space-y-2">
                  {view.members.map((member) => {
                    const turn = memberTurn(view, member);
                    return (
                      <li
                        key={`${member.seedOrder}-${member.label}`}
                        className="flex items-center justify-between gap-3"
                      >
                        <p className="min-w-0 text-sm text-fg">
                          {view.status === "lobby" ? "✓ " : ""}
                          {member.label}
                          {member.isYou ? " · you" : ""}
                          <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
                            {turn}
                          </span>
                        </p>
                        {member.score != null ? (
                          <ArenaScoreChip
                            score={member.score}
                            gameSlug={view.gameSlug}
                            size="xs"
                          />
                        ) : (
                          <span className="font-mono text-xs text-fg-subtle">
                            {turn === "DNF" ? "DNF" : turn === "NO SCORE" ? "No score" : "—"}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </Card>

            {view.status !== "lobby" ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    {view.isComplete ? "Final" : "Leaderboard"}
                  </p>
                  <ol className="space-y-2">
                    {view.leaderboard.map((row) => (
                      <li
                        key={`${row.seedOrder ?? row.label}-${row.rank ?? "x"}`}
                        className="flex items-center justify-between gap-3"
                      >
                        <p className="text-sm text-fg">
                          {row.rank ?? "DNF"} {row.label}
                          {row.rank === 1 && view.isComplete ? " · winner" : ""}
                          {row.isYou ? " · you" : ""}
                        </p>
                        {row.score != null ? (
                          <ArenaScoreChip
                            score={row.score}
                            gameSlug={view.gameSlug}
                            size="xs"
                          />
                        ) : (
                          <span className="font-mono text-xs text-fg-subtle">DNF</span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </Card>
            ) : null}

            {view.isHost && view.status === "lobby" ? (
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-12"
                disabled={pending || !view.canStart}
                onClick={() =>
                  startTransition(async () => {
                    const started = await startArenaPartyAction(roomId);
                    if (!started.ok) {
                      setNote(started.error);
                      return;
                    }
                    track("arena_party_started", { gameSlug: view.gameSlug });
                    await refresh();
                  })
                }
              >
                {pending ? "Starting…" : "Start"}
              </Button>
            ) : null}

            {view.isHost ? (
              <Link
                href={`/app/arena/room/${roomId}/display` as Route}
                target="_blank"
                rel="noreferrer"
                className={linkButtonClasses({
                  variant: "secondary",
                  fullWidth: true,
                  className: "justify-center min-h-12",
                })}
              >
                Open display
              </Link>
            ) : null}

            {view.isHost && view.canPlayAgain ? (
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-12"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const next = await playAgainArenaPartyAction(roomId);
                    if (!next.ok) {
                      setNote(next.error);
                      return;
                    }
                    persistArenaRoomCode(next.roomId, next.issued);
                    track("arena_party_play_again", { gameSlug: view.gameSlug });
                    router.push(`/app/arena/room/${next.roomId}` as Route);
                  })
                }
              >
                {pending ? "Opening…" : "Play again"}
              </Button>
            ) : null}

            {view.isComplete && !view.isHost ? (
              <Link
                href={"/app/arena" as Route}
                className={linkButtonClasses({
                  variant: "secondary",
                  fullWidth: true,
                  className: "justify-center min-h-12",
                })}
              >
                Back to Arena
              </Link>
            ) : null}

            {view.isHost && view.canHostComplete ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full min-h-12"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const ended = await hostCompleteArenaPartyAction(roomId);
                    if (!ended.ok) {
                      setNote(ended.error);
                      return;
                    }
                    await refresh();
                  })
                }
              >
                End room
              </Button>
            ) : null}

            {view.isHost && view.status === "lobby" ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full min-h-12"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const closed = await cancelArenaPartyAction(roomId);
                    if (!closed.ok) {
                      setNote(closed.error);
                      return;
                    }
                    router.push("/app/arena/challenge" as Route);
                  })
                }
              >
                Close room
              </Button>
            ) : null}

            {!view.isHost && view.status === "lobby" ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full min-h-12"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const left = await leaveArenaPartyAction(roomId);
                    if (!left.ok) {
                      setNote(left.error);
                      return;
                    }
                    router.push("/app/arena/challenge" as Route);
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
