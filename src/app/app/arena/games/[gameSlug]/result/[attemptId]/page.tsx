import { redirect, notFound } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaPackResultScreen } from "@/components/arena/arena-pack-result-screen";
import { isArenaPackSlug } from "@/lib/arena/game-definition";

interface Props {
  params: Promise<{ gameSlug: string; attemptId: string }>;
}

export const metadata = { title: "Arena result" };

export default async function ArenaPackResultPage({ params }: Props) {
  if (!FLAGS.gameMode) redirect("/app");
  const { gameSlug, attemptId } = await params;
  if (!isArenaPackSlug(gameSlug) || gameSlug === "just-lift") notFound();
  return <ArenaPackResultScreen gameSlug={gameSlug} attemptId={attemptId} />;
}
