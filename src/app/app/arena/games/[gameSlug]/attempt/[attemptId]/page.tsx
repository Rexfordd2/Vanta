import { redirect, notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaPackAttemptScreen } from "@/components/arena/arena-pack-attempt-screen";
import { isArenaPackSlug } from "@/lib/arena/game-definition";

interface Props {
  params: Promise<{ gameSlug: string; attemptId: string }>;
}

export const metadata = { title: "Arena attempt" };

export default async function ArenaPackAttemptPage({ params }: Props) {
  if (!FLAGS.gameMode) redirect("/app");
  const { gameSlug, attemptId } = await params;
  if (!isArenaPackSlug(gameSlug) || gameSlug === "just-lift") notFound();
  return <ArenaPackAttemptScreen gameSlug={gameSlug} attemptId={attemptId} />;
}
