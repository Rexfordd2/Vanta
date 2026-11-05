import Link from "next/link";
import { BRAND } from "@/config/brand";
import { linkButtonClasses } from "@/components/ui/button";
import { signupAction } from "../actions";

export const metadata = { title: "Invite Required" };

interface Props {
  searchParams: Promise<{ error?: string; next?: string }>;
}

/**
 * Public self-service signup is closed for controlled invite-only beta.
 * Account creation requires a valid invitation delivered by email.
 */
export default async function SignupPage({ searchParams }: Props) {
  const { error, next } = await searchParams;

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          Invitation required
        </h1>
        <p className="text-vanta-smoke text-sm">
          {BRAND.name} is in a controlled invite-only beta. New athlete and coach
          accounts are created only through an invitation from an authorized
          operator or coach — not by public self-service signup.
        </p>
      </div>

      {(error === "invite-required" || error === "signup-closed") && (
        <div
          className="mb-4 p-3 border border-vanta-steel rounded-sm bg-vanta-obsidian"
          role="status"
          aria-live="polite"
        >
          <p className="text-vanta-ash text-sm">
            Direct account creation is disabled. Use your invitation email link,
            sign in if you already have access, or request beta access.
          </p>
        </div>
      )}

      {error === "rate-limited" && (
        <div
          className="mb-4 p-3 border border-signal-red/40 rounded-sm bg-signal-red/10"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-signal-red text-sm">
            Too many attempts. Wait a minute and try again.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <Link
          href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}
          className={linkButtonClasses({ variant: "primary", size: "md" })}
        >
          Sign in
        </Link>
        <Link
          href="/beta"
          className={linkButtonClasses({ variant: "secondary", size: "md" })}
        >
          Request beta access
        </Link>
      </div>

      <div className="mt-8 border-t border-vanta-steel pt-6">
        <p className="text-vanta-smoke text-xs">
          Already received an invitation? Sign in with Clerk and finish enrollment.
          Account access is not a Vanta password.
        </p>
      </div>

      {/* Hidden form posts to signupAction so direct API/form posts are denied server-side. */}
      <form action={signupAction} className="hidden" aria-hidden="true">
        <input type="hidden" name="email" value="" />
        <button type="submit" tabIndex={-1}>
          Denied
        </button>
      </form>
    </>
  );
}
