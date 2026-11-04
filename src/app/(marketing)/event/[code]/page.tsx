import { readSupabaseUser } from "@/lib/auth/request-user";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { previewArenaEventAction } from "@/app/app/arena-event-actions";
import { ArenaEventJoinScreen } from "@/components/arena/arena-event-join-screen";

export const metadata = { title: "Join Arena event" };
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ code: string }>;
}

export default async function PublicArenaEventPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/");
  }
  const { code } = await params;
  const decoded = decodeURIComponent(code);
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await readSupabaseUser(supabase);
  const loaded = await previewArenaEventAction(decoded);
  return (
    <ArenaEventJoinScreen
      code={decoded}
      preview={loaded.ok ? loaded.preview : null}
      error={loaded.ok ? null : loaded.error}
      loggedIn={Boolean(user)}
      showHeader={false}
    />
  );
}
