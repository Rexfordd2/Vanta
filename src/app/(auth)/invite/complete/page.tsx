import { redirect } from "next/navigation";

/** Supabase invite-link completion is retired. Clerk invitations land on /auth/clerk/continue. */
export default function InviteCompletePage() {
  redirect("/login?error=password-login-retired");
}
