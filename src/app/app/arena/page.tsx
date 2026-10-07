import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { listRecentArenaMatchesAction } from "@/app/app/arena-challenge-actions";
import { listRecentArenaPartyAction } from "@/app/app/arena-party-actions";
import { ArenaHomeScreen } from "@/components/arena/arena-home-screen";
import { listPersonalChallengeAttemptsAction } from "@/app/app/actions";
import { buildArenaHomeSnapshot } from "@/lib/arena/home-snapshot";

export const metadata = { title: "Arena" };
export const dynamic = "force-dynamic";

async function loadArenaAttempts() {
  if (FLAGS.demoMode) {
    return { ok: true as const, attempts: [] };
  }
  try {
    const attempts = await listPersonalChallengeAttemptsAction(50);
    return { ok: true as const, attempts };
  } catch {
    return {
      ok: false as const,
      message: "Your scores could not be loaded. Play a game to start a new board.",
    };
  }
}

export default async function ArenaHomePage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }

  const loaded = await loadArenaAttempts();
  const snapshot = buildArenaHomeSnapshot(loaded.ok ? loaded.attempts : []);
  const matches = FLAGS.demoMode ? [] : await listRecentArenaMatchesAction();
  const partyResults = FLAGS.demoMode ? [] : await listRecentArenaPartyAction();

  return (
    <ArenaHomeScreen
      snapshot={snapshot}
      matches={matches}
      partyResults={partyResults}
      loadError={loaded.ok ? null : loaded.message}
    />
  );
}
