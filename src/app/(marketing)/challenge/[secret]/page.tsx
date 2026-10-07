import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { previewArenaChallengeAction } from "@/app/app/arena-challenge-actions";
import { ArenaChallengeJoinScreen } from "@/components/arena/arena-challenge-join-screen";

export const metadata = { title: "Arena Challenge" };
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ secret: string }>;
}

export default async function PublicArenaChallengePage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/");
  }
  const { secret } = await params;
  const decoded = decodeURIComponent(secret);
  const loaded = await previewArenaChallengeAction(decoded);
  return (
    <ArenaChallengeJoinScreen
      secret={decoded}
      preview={loaded.ok ? loaded.preview : null}
      error={loaded.ok ? null : loaded.error}
      showHeader={false}
    />
  );
}
