import { readSupabaseUser } from "@/lib/auth/request-user";
import { notFound, redirect } from "next/navigation";
import type { Route } from "next";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";

interface OwnedRep {
  id: string;
  athlete_id: string;
}

function buildLoginRedirect(nextPath: string): string {
  const params = new URLSearchParams({ next: nextPath });
  return `/login?${params.toString()}`;
}

/**
 * Route-level guard for athlete-owned rep pages.
 *
 * - Unauthenticated users are redirected to login.
 * - Authenticated users who do not own the rep receive a 404.
 */
export async function requireAthleteRepAccessOr404(
  repId: string,
  nextPath: string
): Promise<{ userId: string }> {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await readSupabaseUser(supabase);

  if (!user) {
    redirect(buildLoginRedirect(nextPath) as Route);
  }

  const { data: rep } = await supabase
    .from("rep_captures")
    .select("id, athlete_id")
    .eq("id", repId)
    .eq("athlete_id", user.id)
    .maybeSingle<OwnedRep>();

  if (!rep) {
    notFound();
  }

  return { userId: user.id };
}
