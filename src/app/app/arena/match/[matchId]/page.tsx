import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ArenaMatchScreen } from "@/components/arena/arena-match-screen";

interface Props {
  params: Promise<{ matchId: string }>;
}

export const metadata = { title: "Match | Arena" };

export default async function ArenaMatchPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { matchId } = await params;
  return <ArenaMatchScreen matchId={matchId} />;
}
