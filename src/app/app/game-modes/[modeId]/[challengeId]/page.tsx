import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ChallengeStartScreen } from "@/components/game-modes/game-mode-screens";

interface Props {
  params: Promise<{ modeId: string; challengeId: string }>;
}

export default async function GameModeChallengePage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { modeId, challengeId } = await params;
  return <ChallengeStartScreen modeId={modeId} challengeId={challengeId} />;
}
