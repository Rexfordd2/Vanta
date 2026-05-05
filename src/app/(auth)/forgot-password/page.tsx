import Link from "next/link";
import { focusRingClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestPasswordResetAction } from "../actions";

export const metadata = { title: "Forgot Password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          Reset your password
        </h1>
        <p className="text-vanta-smoke text-sm">
          Enter your email and we&apos;ll send you a reset link.
        </p>
      </div>

      <form action={requestPasswordResetAction} className="flex flex-col gap-4">
        <FormField
          id="email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@email.com"
        />

        <SubmitButton pendingLabel="Sending link…">
          Send Reset Link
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
