import { Suspense } from "react";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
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

export default async function ArenaJustLiftPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const records = await loadRecords();
  return (
    <Suspense fallback={<ScreenLoading title="Just Lift" detail="Loading…" />}>
      <JustLiftHubScreen records={records} />
    </Suspense>
  );
}
