"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { ArenaQrCode } from "@/components/arena/arena-qr-code";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { justLiftMeasurementLabel } from "@/lib/arena/just-lift";
import { formatChallengeScore } from "@/lib/arena/challenge-copy";
import { track } from "@/lib/analytics";
import type { ArenaChallengePreviewView } from "@/app/app/arena-challenge-actions";
import {
  cancelArenaChallengeAction,
  redeemArenaChallengeAction,
} from "@/app/app/arena-challenge-actions";

function loginHref(secret: string): Route {
  return `/login?next=${encodeURIComponent(`/challenge/${secret}`)}` as Route;
}

function signupHref(secret: string): Route {
  return `/signup?next=${encodeURIComponent(`/challenge/${secret}`)}` as Route;
}

export function ArenaChallengeJoinScreen({
  secret,
  preview,
  error,
  showHeader = true,
}: {
  secret: string;
  preview: ArenaChallengePreviewView | null;
  error: string | null;
  showHeader?: boolean;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const card = preview?.card;

  useEffect(() => {
    track("arena_challenge_opened", { loggedIn: Boolean(preview?.loggedIn) });
  }, [preview?.loggedIn]);

  function accept() {
    startTransition(async () => {
      const redeemed = await redeemArenaChallengeAction(secret);
      if (!redeemed.ok) {
        setNote(redeemed.error);
        return;
      }
      track("arena_challenge_accepted", {});
      router.push(`/app/arena/match/${redeemed.matchId}` as Route);
    });
  }

  return (
    <>
      {showHeader ? (
        <AthleteHeader
          title="Challenge"
          back={{ href: "/" as Route, label: "Vanta" }}
        />
      ) : null}
      <main className={athleteMainStack()}>
        {error ? (
          <Card flush className="border-signal-red/30">
            <div className="space-y-3 p-5">
              <h2 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
                {error.includes("expired")
                  ? "This challenge expired."
                  : error.includes("no longer")
                    ? "This challenge is no longer active."
                    : "Challenge not found"}
              </h2>
              <p className="text-sm text-fg-muted">{error}</p>
              <Link
                href={"/app/arena" as Route}
                className={linkButtonClasses({
                  variant: "secondary",
                  fullWidth: true,
                  className: "justify-center",
                })}
              >
                Start a new challenge
              </Link>
            </div>
          </Card>
        ) : null}
        {card ? (
          <>
            <Card flush accent="red">
              <div className="space-y-3 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  You&apos;ve been challenged
                </p>
                <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.12em] text-fg">
                  {card.gameLabel}
                </h2>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                  Score to beat
                </p>
                <p className="font-mono text-5xl font-bold tabular-nums text-fg">
                  {formatChallengeScore(card.scoreToBeat)}
                </p>
                <p className="text-sm text-fg-muted">Think you can beat it?</p>
              </div>
            </Card>
            <Card flush>
              <div className="space-y-2 p-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                  Rules
                </p>
                <p className="text-sm text-fg">{card.rulesLabel}</p>
                {card.measurementLabel ? (
                  <p className="text-xs text-fg-subtle">{card.measurementLabel}</p>
                ) : (
                  <p className="text-xs text-fg-subtle">
                    {justLiftMeasurementLabel("camera_estimated")}
                  </p>
                )}
              </div>
            </Card>
            {preview?.isChallenger ? (
              <p className="text-sm text-fg-muted">
                This is your challenge. Send the link to a friend.
              </p>
            ) : preview?.loggedIn ? (
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-12"
                disabled={pending}
                onClick={accept}
              >
                {pending ? "Joining…" : preview.alreadyJoined ? "Open match" : "Accept challenge"}
              </Button>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                <Link
                  href={loginHref(secret)}
                  className={linkButtonClasses({
                    variant: "primary",
                    fullWidth: true,
                    className: "justify-center min-h-12",
                  })}
                >
                  Accept challenge
                </Link>
                <Link
                  href={signupHref(secret)}
                  className={linkButtonClasses({
                    variant: "secondary",
                    fullWidth: true,
                    className: "justify-center",
                  })}
                >
                  Create account
                </Link>
              </div>
            )}
            {note ? <p className="text-center text-xs text-signal-red">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}

export function ArenaChallengeSharePanel({
  shareUrl,
  shortCode,
  shareText,
  qr,
  matchId,
  canCancel,
}: {
  shareUrl: string;
  shortCode: string;
  shareText: string;
  qr: { size: number; modules: boolean[][] };
  matchId?: string;
  canCancel?: boolean;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <Card flush>
      <div className="space-y-4 p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
          Think you can beat me?
        </p>
        {showQr ? (
          <div className="flex justify-center">
            <ArenaQrCode matrix={qr} label="Challenge QR code" />
          </div>
        ) : null}
        <p className="break-all text-center text-xs text-fg-subtle">{shareUrl}</p>
        <div className="grid grid-cols-1 gap-2">
          <Button
            type="button"
            variant="primary"
            className="w-full min-h-12"
            onClick={() =>
              void (async () => {
                try {
                  if (typeof navigator !== "undefined" && navigator.share) {
                    await navigator.share({ title: "Vanta Arena", text: shareText, url: shareUrl });
                    track("arena_challenge_shared", { method: "share" });
                    setNote("Shared.");
                    return;
                  }
                  await navigator.clipboard.writeText(shareUrl);
                  track("arena_challenge_shared", { method: "copy" });
                  setNote("Copied link.");
                } catch {
                  setNote("Share canceled.");
                }
              })()
            }
          >
            Share
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full min-h-12"
            onClick={() =>
              void navigator.clipboard.writeText(shareUrl).then(
                () => {
                  track("arena_challenge_shared", { method: "copy" });
                  setNote("Copied link.");
                },
                () => setNote("Could not copy.")
              )
            }
          >
            Copy link
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full min-h-12"
            onClick={() => {
              setShowQr((open) => !open);
              if (!showQr) track("arena_challenge_shared", { method: "qr" });
            }}
          >
            {showQr ? "Hide QR" : "Show QR"}
          </Button>
          {canCancel && matchId ? (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const cancelled = await cancelArenaChallengeAction({ matchId });
                  setNote(cancelled.ok ? "Challenge cancelled." : cancelled.error);
                })
              }
            >
              Cancel challenge
            </Button>
          ) : null}
        </div>
        <p className="text-center font-mono text-xs uppercase tracking-[0.16em] text-fg-subtle">
          Code {shortCode}
        </p>
        {note ? <p className="text-center text-xs text-fg-subtle">{note}</p> : null}
      </div>
    </Card>
  );
}
