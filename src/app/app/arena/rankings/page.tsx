import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { loadArenaRankingsAction } from "@/app/app/arena-rankings-actions";
import { ArenaRankingsScreen } from "@/components/arena/arena-rankings-screen";

export const metadata = { title: "Rankings | Arena" };
export const dynamic = "force-dynamic";

export default async function ArenaRankingsPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const snapshot = await loadArenaRankingsAction();
  return <ArenaRankingsScreen snapshot={snapshot} />;
}
