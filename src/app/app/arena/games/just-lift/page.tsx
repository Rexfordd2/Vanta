import { Suspense } from "react";
import { redirect } from "next/navigation";
import { FLAGS, liveBeatEnabled } from "@/config/feature-flags";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";
import { listPersonalChallengeAttemptsAction } from "@/app/app/actions";
import { JustLiftHubScreen } from "@/components/arena/just-lift-hub-screen";
import { listJustLiftPersonalRecords } from "@/lib/arena/just-lift";
import { ScreenLoading } from "@/components/athlete/screen-loading";

export const metadata = { title: "Just Lift | Arena" };
export const dynamic = "force-dynamic";

async function loadRecords() {
  if (FLAGS.demoMode) return [];
  try {
    const attempts = await listPersonalChallengeAttemptsAction(80);
    return listJustLiftPersonalRecords(attempts);
  } catch {
    return [];
  }
}

/** The Live Beat link shows only for adults with the Live Beat switch on. */
async function loadLiveBeatHref(): Promise<string | null> {
  if (!liveBeatEnabled() || FLAGS.demoMode) return null;
  try {
    const access = await getArenaAdultBetaAccessAction();
    return access.allowed ? "/app/arena/games/just-lift/live" : null;
  } catch {
    return null;
  }
}

export default async function ArenaJustLiftPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const [records, liveBeatHref] = await Promise.all([loadRecords(), loadLiveBeatHref()]);
  return (
    <Suspense fallback={<ScreenLoading title="Just Lift" detail="Loading…" />}>
      <JustLiftHubScreen records={records} liveBeatHref={liveBeatHref} />
    </Suspense>
  );
}
