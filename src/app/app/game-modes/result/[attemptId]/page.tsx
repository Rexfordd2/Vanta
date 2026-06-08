import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { GameResultScreen } from "@/components/game-modes/game-mode-screens";

interface Props {
  params: Promise<{ attemptId: string }>;
}

export const metadata = { title: "Game Result" };

export default async function GameModeResultPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { attemptId } = await params;
  return <GameResultScreen attemptId={attemptId} />;
}
