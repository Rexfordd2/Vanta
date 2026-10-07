import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaChallengeHubScreen } from "@/components/arena/arena-challenge-hub-screen";

export const metadata = { title: "Challenge | Arena" };

export default function ArenaChallengePage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <ArenaChallengeHubScreen />;
}
