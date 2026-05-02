import { AthleteTrialsScreen } from "@/components/athlete/demo-screens";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";

export const metadata = { title: "Just Lift" };

export default function AthleteTrialsPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <AthleteTrialsScreen />;
}
