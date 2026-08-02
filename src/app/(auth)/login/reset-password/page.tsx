import Link from "next/link";
import { focusRingClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FormField } from "@/components/ui/form-field";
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
                  : error === "update-failed" || error === "session-expired"
                    ? "Failed to update password. The link may have expired — request a new one."
                    : "Something went wrong. Please try again."}
          </p>
          {(error === "update-failed" || error === "session-expired") && (
            <p className="mt-2 text-sm">
              <Link
                href="/forgot-password"
                className={cn(
                  focusRingClass,
                  "inline-flex rounded-sm text-signal-red underline underline-offset-2 hover:text-vanta-white focus-visible:ring-offset-vanta-black"
                )}
              >
                Request a new reset link
              </Link>
            </p>
          )}
        </div>
      )}

      <form action={updatePasswordAction} className="flex flex-col gap-4">
        <FormField
          id="password"
          name="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="Min. 8 characters"
        />

        <FormField
          id="confirmPassword"
          name="confirmPassword"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="Repeat your password"
        />

        <SubmitButton pendingLabel="Saving…" className="mt-2">
          Set New Password
        </SubmitButton>
      </form>

      <div className="mt-6 pt-6 border-t border-vanta-steel text-center">
        <Link
          href="/login"
          className={cn(
            focusRingClass,
            "inline-flex rounded-sm text-sm text-vanta-ash transition-colors hover:text-vanta-white focus-visible:ring-offset-vanta-black"
          )}
        >
          Back to sign in
        </Link>
      </div>
    </>
  );
}
