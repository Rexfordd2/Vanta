import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaPartyCreateScreen } from "@/components/arena/arena-party-create-screen";

export const metadata = { title: "Play together | Arena" };

export default function ArenaPartyCreatePage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaPartyCreateScreen />;
}
