import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { JustLiftAttemptScreen } from "@/components/arena/just-lift-attempt-screen";

interface Props {
  params: Promise<{ attemptId: string }>;
}

export const metadata = { title: "Just Lift Attempt | Arena" };

export default async function ArenaJustLiftAttemptPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  const { attemptId } = await params;
  return <JustLiftAttemptScreen attemptId={attemptId} />;
}
