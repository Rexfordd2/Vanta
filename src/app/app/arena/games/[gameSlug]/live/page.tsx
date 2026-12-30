import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { FLAGS, liveBeatEnabled, liveMovementGamesEnabled } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { LiveBeatPracticePanel } from "@/components/arena/live-beat-practice-panel";
import { LiveBeatArenaPanel } from "@/components/arena/live-beat-arena-panel";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Live Beat | Arena" };

interface Props {
  params: Promise<{ gameSlug: string }>;
}

/**
 * Live Beat: a live practice set for Beat Drop. Adults-only beta, nothing saved.
 * With the Live Beat v2 switch on, the v2 screen (three movements, pause,
 * full timing results) replaces the first squat-only screen.
 */
export default async function ArenaLiveBeatPage({ params }: Props) {
  if (!FLAGS.gameMode) redirect("/app");
  const { gameSlug } = await params;
  if (gameSlug !== "beat-drop" || !liveMovementGamesEnabled() || FLAGS.demoMode) notFound();
  let blockedMessage: string | null = null;
  try {
    const access = await getArenaAdultBetaAccessAction();
    if (!access.allowed) blockedMessage = access.message;
  } catch {
    notFound();
  }
  return (
    <>
      <AthleteHeader
        title="Live Beat"
        back={{ href: "/app/arena/games/beat-drop" as Route, label: "Beat Drop" }}
      />
      <main className={athleteMainStack()}>
        {blockedMessage ? (
          <Card flush>
            <p className="p-5 text-sm text-fg-muted">{blockedMessage}</p>
          </Card>
        ) : liveBeatEnabled() ? (
          <LiveBeatArenaPanel game="beat-drop" />
        ) : (
          <LiveBeatPracticePanel />
        )}
      </main>
    </>
  );
}
