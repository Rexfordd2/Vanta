import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { FLAGS, liveBeatEnabled } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { LiveBeatArenaPanel } from "@/components/arena/live-beat-arena-panel";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";
import { defaultBpmForJustLiftExercise } from "@/lib/arena/just-lift";
import { liveBeatMovementForExercise, type LiveBeatMovementId } from "@/lib/game/live-beat-movements";

export const dynamic = "force-dynamic";

export const metadata = { title: "Live Beat | Just Lift" };

interface Props {
  searchParams: Promise<{ exercise?: string }>;
}

/**
 * Live Beat for Just Lift: squats or jumps to the click with the live camera.
 * Adults-only beta, practice only, nothing saved. Uploaded clips stay the
 * Just Lift grade. Only the Just Lift exercises the live camera can count are
 * offered; the tempo starts from that exercise's own target BPM.
 */
export default async function JustLiftLiveBeatPage({ searchParams }: Props) {
  if (!FLAGS.gameMode) redirect("/app");
  if (!liveBeatEnabled() || FLAGS.demoMode) notFound();
  const { exercise } = await searchParams;
  let blockedMessage: string | null = null;
  try {
    const access = await getArenaAdultBetaAccessAction();
    if (!access.allowed) blockedMessage = access.message;
  } catch {
    notFound();
  }
  const allowed: LiveBeatMovementId[] = ["squat", "jump"];
  const picked = liveBeatMovementForExercise(exercise ?? "squat") ?? "squat";
  const bpm = defaultBpmForJustLiftExercise(picked === "jump" ? "jump" : "squat");
  return (
    <>
      <AthleteHeader title="Live Beat" back={{ href: "/app/arena/games/just-lift" as Route, label: "Just Lift" }} />
      <main className={athleteMainStack()}>
        {blockedMessage ? (
          <Card flush>
            <p className="p-5 text-sm text-fg-muted">{blockedMessage}</p>
          </Card>
        ) : (
          <LiveBeatArenaPanel game="just-lift" defaultMovement={picked} defaultBpm={bpm} allowedMovements={allowed} />
        )}
      </main>
    </>
  );
}
