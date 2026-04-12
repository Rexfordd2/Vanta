import Link from "next/link";
import { BRAND, COPY } from "@/config/brand";
import { SubmitButton } from "@/components/ui/submit-button";
import { loginAction } from "../actions";

export const metadata = { title: "Sign In" };

interface Props {
  searchParams: Promise<{
    next?: string;
    message?: string;
    error?: string;
  }>;
}

export default async function LoginPage({ searchParams }: Props) {
  const { next, message, error } = await searchParams;

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          {COPY.auth.loginTitle}
        </h1>
        <p className="text-vanta-smoke text-sm">{COPY.auth.loginSubtitle}</p>
      </div>

      {message === "check-email" && (
        <div
          className="mb-4 p-3 border border-vanta-steel rounded-sm bg-vanta-obsidian"
          role="status"
          aria-live="polite"
        >
          <p className="text-vanta-ash text-sm">
            Check your email — we&apos;ve sent you a link to continue.
          </p>
        </div>
      )}

      {error && (
        <div
          className="mb-4 p-3 border border-signal-red/40 rounded-sm bg-signal-red/10"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-signal-red text-sm">
            {error === "invalid-credentials"
              ? "Invalid email or password."
              : error === "auth-callback-failed"
                ? "The link has expired or is invalid. Please sign in again."
                : error === "fields-required"
                  ? "Email and password are required."
                  : "Something went wrong. Please try again."}
          </p>
        </div>
      )}

      <form action={loginAction} className="flex flex-col gap-4">
        {next && <input type="hidden" name="next" value={next} />}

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

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="label">
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-vanta-ash text-xs font-mono hover:text-vanta-white transition-colors focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
            >
              Forgot password?
            </Link>
          </div>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            placeholder="••••••••"
            className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
          />
        </div>

        <SubmitButton pendingLabel="Signing in…" className="mt-2">
          {BRAND.cta.signIn}
        </SubmitButton>
      </form>

      <div className="mt-6 pt-6 border-t border-vanta-steel text-center">
        <p className="text-vanta-smoke text-xs">
          Don&apos;t have an account?{" "}
          <Link
            href="/signup"
            className="text-vanta-ash hover:text-vanta-white transition-colors"
          >
            Sign up
          </Link>
        </p>
      </div>
    </>
  );
}
