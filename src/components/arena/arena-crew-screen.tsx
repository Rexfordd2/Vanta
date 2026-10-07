"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { ArenaQrCode } from "@/components/arena/arena-qr-code";
import { COPY } from "@/config/brand";
import {
  disbandArenaCrewAction,
  getArenaCrewViewAction,
  leaveArenaCrewAction,
  rotateArenaCrewCodeAction,
  type ArenaCrewShare,
  type ArenaCrewView,
} from "@/app/app/arena-crew-actions";
import { getArenaCrewSeasonContributionAction } from "@/app/app/arena-season-actions";
import { persistArenaCrewCode, readArenaCrewCode } from "@/lib/arena/crew-client";
import { ARENA_CREW_POLL_MS, type ArenaCrewContribution } from "@/lib/arena/crew-ui";

export function ArenaCrewScreen({ crewId }: { crewId: string }) {
  const router = useRouter();
  const [view, setView] = useState<ArenaCrewView | null>(null);
  const [contributions, setContributions] = useState<ArenaCrewContribution[] | null>(null);
  const [crewScore, setCrewScore] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [issued, setIssued] = useState<ArenaCrewShare | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    const loaded = await getArenaCrewViewAction(crewId);
    if (!loaded.ok) {
      setError(loaded.error);
      return;
    }
    setError(null);
    setView(loaded.view);
    const scored = await getArenaCrewSeasonContributionAction(crewId);
    if (scored.ok) {
      setContributions(scored.contribution.contributions);
      setCrewScore(scored.contribution.ranked ? scored.contribution.score : null);
    }
  }, [crewId]);

  useEffect(() => {
    setIssued(readArenaCrewCode(crewId));
  }, [crewId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, ARENA_CREW_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return (
    <>
      <AthleteHeader
        title={COPY.arena.crew.title}
        back={{ href: "/app/arena/crew" as Route, label: "Crews" }}
      />
      <main className={athleteMainStack()}>
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {view ? (
          <>
            <Card flush accent="red">
              <div className="space-y-3 p-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {view.status === "active" ? "Active" : "Disbanded"}
                </p>
                <h1 className="font-mono text-3xl font-bold uppercase tracking-[0.12em] text-fg">
                  {view.name}
                </h1>
                <p className="text-sm text-fg-muted">{view.fairnessDetail}</p>
                <p className="text-xs text-fg-subtle">{COPY.arena.crew.compete}</p>
                {crewScore != null ? (
                  <p className="font-mono text-sm text-fg">Season score {Math.round(crewScore)}</p>
                ) : (
                  <p className="text-xs text-fg-subtle">Two scorers needed to rank.</p>
                )}
              </div>
            </Card>

            {view.isCaptain && view.status === "active" ? (
              <Card flush>
                <div className="space-y-3 p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                    Invite
                  </p>
                  {issued ? (
                    <>
                      <p className="font-mono text-4xl font-bold tracking-[0.18em] text-fg">
                        {issued.shortCode}
                      </p>
                      <ArenaQrCode matrix={issued.qr} label="Scan to join this crew" />
                      <p className="break-all text-xs text-fg-subtle">{issued.shareUrl}</p>
                    </>
                  ) : (
                    <p className="text-sm text-fg-muted">Show a join code for this device.</p>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        const rotated = await rotateArenaCrewCodeAction(crewId);
                        if (!rotated.ok) {
                          setNote(rotated.error);
                          return;
                        }
                        persistArenaCrewCode(crewId, rotated.issued);
                        setIssued(rotated.issued);
                      })
                    }
                  >
                    {pending ? "Updating…" : issued ? "Refresh code" : "Show join code"}
                  </Button>
                </div>
              </Card>
            ) : null}

            <Card flush>
              <div className="space-y-3 p-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                  Members
                </p>
                <ol className="space-y-2">
                  {view.members.map((member) => {
                    const contribution = contributions?.find((row) => row.athleteId === member.athleteId);
                    return (
                      <li
                        key={member.athleteId}
                        className="flex items-center justify-between gap-3"
                      >
                        <p className="text-sm text-fg">
                          {member.seedOrder}. {member.label}
                          {member.isYou ? " · you" : ""}
                          {member.isCaptain ? " · captain" : ""}
                          {contribution?.capped ? " · capped" : ""}
                        </p>
                        <span className="font-mono text-xs text-fg-subtle">
                          {contribution ? Math.round(contribution.counted) : "—"}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </Card>

            <Link
              href={"/app/arena/season" as Route}
              className={linkButtonClasses({
                variant: "secondary",
                fullWidth: true,
                className: "justify-center",
              })}
            >
              Season standings
            </Link>

            {view.status === "active" && !view.isCaptain ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const left = await leaveArenaCrewAction(crewId);
                    if (!left.ok) {
                      setNote(left.error);
                      return;
                    }
                    router.push("/app/arena/crew" as Route);
                  })
                }
              >
                Leave
              </Button>
            ) : null}

            {view.isCaptain && view.status === "active" ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const closed = await disbandArenaCrewAction(crewId);
                    if (!closed.ok) {
                      setNote(closed.error);
                      return;
                    }
                    router.push("/app/arena/crew" as Route);
                  })
                }
              >
                Disband crew
              </Button>
            ) : null}
            {note ? <p className="text-center text-xs text-fg-subtle">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
