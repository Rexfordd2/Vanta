import Link from "next/link";
import { BRAND, COPY } from "@/config/brand";
import { focusRingClass } from "@/components/ui/button";
import { FormField, formControlInputClasses } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/utils";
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

        <FormField
          id="email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@email.com"
        />

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="label">
              Password
            </label>
            <Link
              href="/forgot-password"
              className={cn(
                "text-vanta-ash text-xs font-mono hover:text-vanta-white transition-colors rounded-sm",
                focusRingClass
              )}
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
            className={formControlInputClasses()}
          />
        </div>

        <SubmitButton pendingLabel="Signing in…" className="mt-2">
          {BRAND.cta.signIn}
        </SubmitButton>
      </form>

      <div className="mt-6 pt-6 border-t border-vanta-steel text-center">
        <p className="text-vanta-smoke text-xs">
          Need access?{" "}
          <Link
            href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"}
            className={cn(
              focusRingClass,
              "rounded-sm text-vanta-ash transition-colors hover:text-vanta-white focus-visible:ring-offset-vanta-black"
            )}
          >
            Invitation required
          </Link>
          {" · "}
          <Link
            href="/beta"
            className={cn(
              focusRingClass,
              "rounded-sm text-vanta-ash transition-colors hover:text-vanta-white focus-visible:ring-offset-vanta-black"
            )}
          >
            Request beta access
          </Link>
        </p>
      </div>
    </>
  );
}
