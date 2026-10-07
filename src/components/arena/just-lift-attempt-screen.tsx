"use client";

import { useEffect, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { linkButtonClasses } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { getJustLiftArenaAttemptAction } from "@/app/app/arena-just-lift-actions";

export function JustLiftAttemptScreen({ attemptId }: { attemptId: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [captureHref, setCaptureHref] = useState<string | null>(null);
  const [repCaptureId, setRepCaptureId] = useState<string | null>(null);
  const [name, setName] = useState("Just Lift");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const attempt = await getJustLiftArenaAttemptAction(attemptId);
      if (cancelled) return;
      setLoading(false);
      if (!attempt) {
        setError("Attempt not found.");
        return;
      }
      setName(attempt.challengeName);
      setCaptureHref(attempt.captureHref);
      setRepCaptureId(attempt.repCaptureId);
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  return (
    <>
      <AthleteHeader
        title="Just Lift"
        back={{ href: "/app/arena/games/just-lift" as Route, label: "Just Lift" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-1">
          <h2 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
            {name}
          </h2>
          <p className="text-sm text-fg-muted">
            Upload a clip, then we score only what the camera can actually measure.
          </p>
        </header>
        {loading ? (
          <Card flush>
            <p className="p-5 text-sm text-fg-muted">Loading attempt…</p>
          </Card>
        ) : null}
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {captureHref ? (
          <Link
            href={captureHref as Route}
            className={linkButtonClasses({
              variant: "primary",
              size: "lg",
              fullWidth: true,
              className: "justify-center",
            })}
          >
            Record / upload
          </Link>
        ) : null}
        {repCaptureId ? (
          <Link
            href={`/app/arena/games/just-lift/result/${attemptId}` as Route}
            className={linkButtonClasses({
              variant: "secondary",
              fullWidth: true,
              className: "justify-center",
            })}
          >
            Open score
          </Link>
        ) : null}
      </main>
    </>
  );
}
