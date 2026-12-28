import { redirect, notFound } from "next/navigation";
import { FLAGS, liveMovementGamesEnabled, reactBodyInputEnabled } from "@/config/feature-flags";
import { ArenaPackHubScreen } from "@/components/arena/arena-pack-hub-screen";
import { isArenaPackSlug } from "@/lib/arena/game-definition";
import { getArenaGameDefinition } from "@/lib/arena/game-pack";
import { listPersonalChallengeAttemptsAction } from "@/app/app/actions";
import { parseArenaPackMeta, pickArenaPackScore } from "@/lib/arena/pack-attempt";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ gameSlug: string }>;
}

export async function generateMetadata({ params }: Props) {
  const { gameSlug } = await params;
  const game = getArenaGameDefinition(gameSlug);
  return { title: game ? `${game.name} | Arena` : "Arena" };
}

export default async function ArenaPackGamePage({ params }: Props) {
  if (!FLAGS.gameMode) redirect("/app");
  const { gameSlug } = await params;
  if (!isArenaPackSlug(gameSlug) || gameSlug === "just-lift") notFound();
  const game = getArenaGameDefinition(gameSlug);
  if (!game || game.availability !== "live") notFound();

  let blockedMessage: string | null = null;
  if (game.audience === "adults_beta") {
    if (FLAGS.demoMode) notFound();
    try {
      const access = await getArenaAdultBetaAccessAction();
      if (!access.allowed) blockedMessage = access.message;
    } catch {
      notFound();
    }
  }

  // Live Beat practice shows on Beat Drop for adults when live movement games are on.
  let liveBeatHref: string | null = null;
  if (gameSlug === "beat-drop" && liveMovementGamesEnabled() && !FLAGS.demoMode) {
    try {
      const access = await getArenaAdultBetaAccessAction();
      if (access.allowed) liveBeatHref = "/app/arena/games/beat-drop/live";
    } catch {
      liveBeatHref = null;
    }
  }

  // Tap or Body on the React game: adults only, both switches on. Under-18 and
  // unknown ages never see the Body choice; the server checks again on start.
  let bodyInputAvailable = false;
  if (gameSlug === "react" && reactBodyInputEnabled() && !FLAGS.demoMode) {
    const moveOnCue = getArenaGameDefinition("move-on-cue");
    if (moveOnCue?.availability === "live") {
      try {
        const access = await getArenaAdultBetaAccessAction();
        bodyInputAvailable = access.allowed;
      } catch {
        bodyInputAvailable = false;
      }
    }
  }

  let records: { label: string; score: number; comparableKey: string }[] = [];
  if (!FLAGS.demoMode) {
    try {
      const attempts = await listPersonalChallengeAttemptsAction(80);
      const best = new Map<string, { label: string; score: number; comparableKey: string }>();
      for (const attempt of attempts) {
        const meta = parseArenaPackMeta(attempt.rawOutput ?? null);
        if (!meta || meta.gameSlug !== gameSlug) continue;
        const score = pickArenaPackScore({
          gameSlug,
          rhythmScore: attempt.rhythmScore,
          movementScore: attempt.movementScore,
        });
        if (score == null) continue;
        const existing = best.get(meta.comparableKey);
        if (!existing || score > existing.score) {
          best.set(meta.comparableKey, {
            label: attempt.challengeName,
            score,
            comparableKey: meta.comparableKey,
          });
        }
      }
      records = [...best.values()];
    } catch {
      records = [];
    }
  }

  return (
    <ArenaPackHubScreen
      gameSlug={gameSlug}
      records={records}
      blockedMessage={blockedMessage}
      liveBeatHref={liveBeatHref}
      bodyInputAvailable={bodyInputAvailable}
    />
  );
}
