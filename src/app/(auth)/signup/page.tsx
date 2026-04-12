import Link from "next/link";
import { BRAND, COPY } from "@/config/brand";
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
          <div className="flex flex-col gap-1.5">
            <label htmlFor="firstName" className="label">
              First name
            </label>
            <input
              id="firstName"
              name="firstName"
              type="text"
              autoComplete="given-name"
              required
              placeholder="First"
              className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="lastName" className="label">
              Last name
            </label>
            <input
              id="lastName"
              name="lastName"
              type="text"
              autoComplete="family-name"
              required
              placeholder="Last"
              className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
            />
          </div>
        </div>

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
          <label htmlFor="password" className="label">
            Password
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
            className="text-vanta-ash hover:text-vanta-white transition-colors"
          >
            Sign in
          </Link>
        </p>
      </div>
    </>
  );
}
