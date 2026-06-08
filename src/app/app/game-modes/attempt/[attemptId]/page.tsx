import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { AttemptScreen } from "@/components/game-modes/game-mode-screens";

interface Props {
  params: Promise<{ attemptId: string }>;
}

export const metadata = { title: "Game Attempt" };

export default async function GameAttemptPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { attemptId } = await params;
  return <AttemptScreen attemptId={attemptId} />;
}
