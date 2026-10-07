import { MetronomeModeScreen } from "@/components/athlete/metronome-mode";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";

export const metadata = { title: "Metronome | Just Lift" };

export default async function MetronomePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const params = await searchParams;
  return <MetronomeModeScreen arenaReturn={params.from === "arena"} />;
}
