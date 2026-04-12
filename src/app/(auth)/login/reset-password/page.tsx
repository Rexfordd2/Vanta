import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { updatePasswordAction } from "../../actions";

export const metadata = { title: "Set New Password" };

interface Props {
  searchParams: Promise<{ error?: string }>;
}

export default async function ResetPasswordPage({ searchParams }: Props) {
  const { error } = await searchParams;

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          Set a new password
        </h1>
        <p className="text-vanta-smoke text-sm">
          Choose a strong password — at least 8 characters.
        </p>
      </div>

      {error && (
        <div
          className="mb-4 p-3 border border-signal-red/40 rounded-sm bg-signal-red/10"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-signal-red text-sm">
            {error === "passwords-mismatch"
              ? "Passwords do not match."
              : error === "password-too-short"
                ? "Password must be at least 8 characters."
                : error === "fields-required"
                  ? "Both fields are required."
                  : error === "update-failed"
                    ? "Failed to update password. The link may have expired — request a new one."
                    : "Something went wrong. Please try again."}
          </p>
        </div>
      )}

      <form action={updatePasswordAction} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="label">
            New password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            placeholder="Min. 8 characters"
            className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="confirmPassword" className="label">
            Confirm new password
          </label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            placeholder="Repeat your password"
            className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
          />
        </div>

        <SubmitButton pendingLabel="Saving…" className="mt-2">
          Set New Password
        </SubmitButton>
      </form>

      <div className="mt-6 pt-6 border-t border-vanta-steel text-center">
        <Link
          href="/login"
          className="text-vanta-ash hover:text-vanta-white transition-colors text-sm"
        >
          Back to sign in
        </Link>
      </div>
    </>
  );
}
