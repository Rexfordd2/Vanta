import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaEventCreateScreen } from "@/components/arena/arena-event-create-screen";

export const metadata = { title: "Host event | Arena" };

export default function ArenaEventCreatePage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaEventCreateScreen />;
}
