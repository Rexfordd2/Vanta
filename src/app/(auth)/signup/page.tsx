import Link from "next/link";
import { BRAND, COPY } from "@/config/brand";
import { focusRingClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { signupAction } from "../actions";

export const metadata = { title: "Create Account" };

interface Props {
  searchParams: Promise<{ error?: string }>;
}

export default async function SignupPage({ searchParams }: Props) {
  const { error } = await searchParams;

  return (
    <>
      {error && (
        <div
          className="mb-4 p-3 border border-signal-red/40 rounded-sm bg-signal-red/10"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-signal-red text-sm">
            {error === "already-registered"
              ? "An account with this email already exists."
              : error === "password-too-short"
                ? "Password must be at least 8 characters."
                : error === "invalid-role"
                  ? "Please select a valid role."
                  : error === "fields-required"
                    ? "All fields are required."
                    : error === "email-rate-limit"
                      ? "Too many signup emails were requested. Wait a minute and try again."
                      : error === "invalid-email"
                        ? "Enter a valid email address."
                        : error === "profile-setup-failed"
                          ? "Account setup failed. Please try again."
                          : "Account creation failed. Please try again."}
          </p>
        </div>
      )}

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          {COPY.auth.signupTitle}
        </h1>
        <p className="text-vanta-smoke text-sm">{COPY.auth.signupSubtitle}</p>
      </div>

      <form action={signupAction} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField
            id="firstName"
            name="firstName"
            label="First name"
            autoComplete="given-name"
            required
            placeholder="First"
          />
          <FormField
            id="lastName"
            name="lastName"
            label="Last name"
            autoComplete="family-name"
            required
            placeholder="Last"
          />
        </div>

        <FormField
          id="email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@email.com"
        />

        <FormField
          id="password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="Min. 8 characters"
        />

        {/* Role selector — values come from the DB enum, not hardcoded in UI logic */}
        <div className="flex flex-col gap-1.5">
          <p id="signup-role-label" className="label">
            I am a
          </p>
          <div
            className="grid grid-cols-2 gap-2"
            role="radiogroup"
            aria-labelledby="signup-role-label"
          >
            {(
              [
                { value: "athlete", label: "Athlete" },
                { value: "coach", label: "Coach" },
              ] as const
            ).map((r) => (
              <label
                key={r.value}
                className="flex items-center gap-2 p-3 border border-vanta-steel rounded-sm cursor-pointer hover:border-vanta-iron transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-signal-blue has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-vanta-black"
              >
                <input
                  type="radio"
                  name="role"
                  value={r.value}
                  required
                  className="accent-signal-red shrink-0"
                />
                <span className="text-vanta-ash text-sm font-mono">
                  {r.label}
                </span>
              </label>
            ))}
          </div>
        </div>

        <SubmitButton pendingLabel="Creating account…" className="mt-2">
          {BRAND.cta.createAccount}
        </SubmitButton>
      </form>

      <div className="mt-6 pt-6 border-t border-vanta-steel text-center">
        <p className="text-vanta-smoke text-xs">
          Already have an account?{" "}
          <Link
            href="/login"
            className={cn(
              focusRingClass,
              "rounded-sm text-vanta-ash transition-colors hover:text-vanta-white focus-visible:ring-offset-vanta-black"
            )}
          >
            Sign in
          </Link>
        </p>
      </div>
    </>
  );
}
