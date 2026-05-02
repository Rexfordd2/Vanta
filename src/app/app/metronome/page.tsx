import { MetronomeModeScreen } from "@/components/athlete/metronome-mode";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";

export const metadata = { title: "Metronome | Just Lift" };

export default function MetronomePage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  return <MetronomeModeScreen />;
}
