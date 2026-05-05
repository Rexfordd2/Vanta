"use client";

import type { Route } from "next";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { FLAGS } from "@/config/feature-flags";
import { athleteMainSpaced } from "@/components/shell/athlete-main-classes";

export function ScreenLoading({
  title,
  detail = "Fetching your workspace and latest analysis state.",
  backFallback,
}: {
  title: string;
  detail?: string;
  /** When deep routes load demo state, lets users escape without waiting. */
  backFallback?: { href: Route; label?: string };
}) {
  const modeBadge = FLAGS.demoMode ? "demo" : "info";

  return (
    <>
      <AthleteHeader title={title} back={backFallback} />
      <main
        className={cn(athleteMainSpaced(), "justify-start")}
        aria-busy="true"
        aria-live="polite"
        aria-label={`Loading ${title}`}
      >
        <Card flush className="border-edge/80 bg-depth/90 shadow-vanta-md">
          <div className="flex flex-col gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={modeBadge}>{FLAGS.demoMode ? "Demo workspace" : "Athlete workspace"}</Badge>
              <Skeleton className="h-6 w-32" aria-hidden />
            </div>
            <p className="text-base font-medium text-fg">{title}</p>
            <p className="text-sm leading-relaxed text-fg-muted">{detail}</p>
            <Skeleton className="h-2 w-full rounded-sm bg-edge/50" aria-hidden />
            <div className="grid gap-2 sm:grid-cols-3" aria-hidden>
              <Skeleton className="h-16 rounded-sm bg-edge/35" />
              <Skeleton className="h-16 rounded-sm bg-edge/35" />
              <Skeleton className="h-16 rounded-sm bg-edge/35" />
            </div>
          </div>
        </Card>
      </main>
    </>
  );
}
