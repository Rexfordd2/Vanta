import Link from "next/link";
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
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="label">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@email.com"
            className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
          />
        </div>

        <SubmitButton pendingLabel="Sending link…">
          Send Reset Link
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
