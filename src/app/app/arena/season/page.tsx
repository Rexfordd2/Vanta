import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaSeasonScreen } from "@/components/arena/arena-season-screen";

export const metadata = { title: "Season | Arena" };
export const dynamic = "force-dynamic";

export default function ArenaSeasonPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaSeasonScreen />;
}
