import { readSupabaseUser } from "@/lib/auth/request-user";
import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { previewArenaCrewAction } from "@/app/app/arena-crew-actions";
import { ArenaCrewJoinScreen } from "@/components/arena/arena-crew-join-screen";

export const metadata = { title: "Join Arena crew" };
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ code: string }>;
}

export default async function PublicArenaCrewPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/");
  }
  const { code } = await params;
  const decoded = decodeURIComponent(code);
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await readSupabaseUser(supabase);
  const loaded = await previewArenaCrewAction(decoded);
  return (
    <ArenaCrewJoinScreen
      code={decoded}
      preview={loaded.ok ? loaded.preview : null}
      error={loaded.ok ? null : loaded.error}
      loggedIn={Boolean(user)}
      showHeader={false}
    />
  );
}
