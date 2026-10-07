import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { JustLiftResultScreen } from "@/components/arena/just-lift-result-screen";

interface Props {
  params: Promise<{ attemptId: string }>;
}

export const metadata = { title: "Just Lift Result | Arena" };

export default async function ArenaJustLiftResultPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { attemptId } = await params;
  return <JustLiftResultScreen attemptId={attemptId} />;
}
