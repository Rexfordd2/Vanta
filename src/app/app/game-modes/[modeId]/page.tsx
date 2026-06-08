import { redirect } from "next/navigation";
import type { Route } from "next";
import { FLAGS } from "@/config/feature-flags";
import { getTrainingGameMode } from "@/lib/game/training-game-config";
import { GameModeDetailScreen } from "@/components/game-modes/game-mode-screens";

interface Props {
  params: Promise<{ modeId: string }>;
}

export default async function DynamicGameModePage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { modeId } = await params;
  const mode = getTrainingGameMode(modeId);
  if (!mode) {
    redirect("/app/game-modes" as Route);
  }
  return <GameModeDetailScreen mode={mode} />;
}
