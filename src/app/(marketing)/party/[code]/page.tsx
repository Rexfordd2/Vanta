import { readSupabaseUser } from "@/lib/auth/request-user";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import {
  joinArenaPartyAction,
  previewArenaPartyAction,
} from "@/app/app/arena-party-actions";
import { ArenaPartyJoinScreen } from "@/components/arena/arena-party-join-screen";

export const metadata = { title: "Join Arena room" };
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ code: string }>;
}

export default async function PublicArenaPartyPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/");
  }
  const { code } = await params;
  const decoded = decodeURIComponent(code);
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await readSupabaseUser(supabase);
  const loaded = await previewArenaPartyAction(decoded);
  let joinError: string | null = null;
  if (user) {
    const joined = await joinArenaPartyAction(decoded);
    if (joined.ok) {
      redirect(`/app/arena/room/${joined.roomId}`);
    }
    joinError = joined.error;
  }
  return (
    <ArenaPartyJoinScreen
      code={decoded}
      preview={loaded.ok ? loaded.preview : null}
      error={loaded.ok ? joinError : loaded.error}
      loggedIn={Boolean(user)}
      showHeader={false}
    />
  );
}
