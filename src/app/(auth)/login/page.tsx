import { SignIn } from "@clerk/nextjs";
import { COPY } from "@/config/brand";

export const metadata = { title: "Sign In" };

interface Props {
  searchParams: Promise<{
    next?: string;
    message?: string;
    error?: string;
  }>;
}

export default async function LoginPage({ searchParams }: Props) {
  const { next, error } = await searchParams;
  const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  const clerkReady = clerkKey.startsWith("pk_test_") || clerkKey.startsWith("pk_live_");
  const safeNext = next?.startsWith("/") && !next.startsWith("//") ? next : "/app";
  const continueUrl = `/auth/clerk/continue?next=${encodeURIComponent(safeNext)}`;

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">{COPY.auth.loginTitle}</h1>
        <p className="text-vanta-smoke text-sm">{COPY.auth.loginSubtitle}</p>
      </div>

      {error === "password-login-retired" && (
        <p className="mb-4 text-sm text-vanta-ash" role="status">
          Password sign-in is retired. Continue with the shared Clerk account.
        </p>
      )}

      {error === "verified-email-required" && (
        <p className="mb-4 text-sm text-vanta-ash" role="alert">
          This account needs a verified email address before Vanta can open a profile.
        </p>
      )}

      {error === "profile-provision-failed" && (
        <p className="mb-4 text-sm text-vanta-ash" role="alert">
          Vanta could not save the verified email on this profile. Sign in again.
        </p>
      )}

      {clerkReady ? (
        <SignIn forceRedirectUrl={continueUrl} signUpUrl="/signup" />
      ) : (
        <p className="text-sm text-vanta-ash">Sign-in is not configured for this environment.</p>
      )}
    </>
  );
}
