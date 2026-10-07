import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaPlayScreen } from "@/components/arena/arena-play-screen";

export const metadata = { title: "Play | Arena" };

export default function ArenaPlayPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaPlayScreen />;
}
