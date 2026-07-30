"use client";

import Link from "next/link";
import { useState } from "react";
import { BRAND, COPY } from "@/config/brand";
import { focusRingClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { signupAction } from "../actions";
import { track } from "@/lib/analytics";
import { AGE_BANDS, AGE_BAND_LABELS, type AgeBand } from "@/lib/trust/age-band";

interface Props {
  error?: string;
}

const ERROR_COPY: Record<string, string> = {
  "already-registered": "An account with this email already exists.",
  "password-too-short": "Password must be at least 8 characters.",
  "invalid-role": "Please select a valid role.",
  "fields-required": "All fields are required.",
  "email-rate-limit": "Too many signup emails were requested. Wait a minute and try again.",
  "invalid-email": "Enter a valid email address.",
  "profile-setup-failed": "Account setup failed. Please try again.",
  "rate-limited": "Too many signup attempts. Wait a minute and try again.",
  "under-13-blocked":
    "Self-service signup is not available for under-13 athletes. A compliant guardian/parent flow is not yet approved — contact support via your coach program.",
  "guardian-required":
    "Athletes under 18 need a guardian email and attestation before creating an account.",
  "terms-required": "Accept the Terms to continue.",
  "video-consent-required": "Acknowledge the video and data-use explanation to continue.",
  "age-band-required": "Select your age band to continue.",
};

export function SignupForm({ error }: Props) {
  const [role, setRole] = useState<"athlete" | "coach" | "">("");
  const [ageBand, setAgeBand] = useState<AgeBand | "">("");

  const showGuardian =
    role === "athlete" && (ageBand === "13_to_15" || ageBand === "16_to_17");
  const under13 = role === "athlete" && ageBand === "under_13";

  return (
    <>
      {error && (
        <div
          className="mb-4 p-3 border border-signal-red/40 rounded-sm bg-signal-red/10"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-signal-red text-sm">
            {ERROR_COPY[error] ?? "Account creation failed. Please try again."}
          </p>
        </div>
      )}

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          {COPY.auth.signupTitle}
        </h1>
        <p className="text-vanta-smoke text-sm">{COPY.auth.signupSubtitle}</p>
      </div>

      <form
        action={signupAction}
        className="flex flex-col gap-4"
        onSubmit={() => {
          if (role === "coach") {
            track("coach_signup", { role: "coach" });
            track("signup", { role: "coach" });
          } else if (role === "athlete") {
            track("signup", { role: "athlete" });
          }
        }}
      >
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
                  onChange={() => setRole(r.value)}
                />
                <span className="text-vanta-ash text-sm font-mono">{r.label}</span>
              </label>
            ))}
          </div>
        </div>

        {role === "athlete" && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ageBand" className="label">
              Age band
            </label>
            <select
              id="ageBand"
              name="ageBand"
              required
              value={ageBand}
              onChange={(e) => setAgeBand(e.target.value as AgeBand | "")}
              className="w-full rounded-sm border border-vanta-steel bg-vanta-black px-3 py-2 text-sm text-vanta-ash"
            >
              <option value="">Select…</option>
              {AGE_BANDS.map((band) => (
                <option key={band} value={band}>
                  {AGE_BAND_LABELS[band]}
                </option>
              ))}
            </select>
            <p className="text-vanta-smoke text-xs">
              Under-13 self-service signup is blocked until a compliant guardian
              flow is approved.
            </p>
          </div>
        )}

        {showGuardian && (
          <div className="flex flex-col gap-3 rounded-sm border border-vanta-steel p-3">
            <FormField
              id="guardianEmail"
              name="guardianEmail"
              label="Guardian / parent email"
              type="email"
              required
              placeholder="guardian@email.com"
            />
            <label className="flex items-start gap-2 text-sm text-vanta-ash">
              <input
                type="checkbox"
                name="guardianAttestation"
                required
                className="mt-1 accent-signal-red"
              />
              <span>
                I confirm a parent or guardian can be contacted at this email
                about this athlete account and training video use. This is not a
                verified parental-consent system.
              </span>
            </label>
          </div>
        )}

        {under13 && (
          <p className="text-signal-red text-sm" role="status">
            Self-service accounts for under-13 athletes are not available. Ask
            your coach/program to contact Vanta support.
          </p>
        )}

        <label className="flex items-start gap-2 text-sm text-vanta-ash">
          <input
            type="checkbox"
            name="termsAccepted"
            required
            className="mt-1 accent-signal-red"
          />
          <span>
            I agree to the{" "}
            <Link href="/terms" className="underline hover:text-vanta-white">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline hover:text-vanta-white">
              Privacy
            </Link>{" "}
            information.
          </span>
        </label>

        <label className="flex items-start gap-2 text-sm text-vanta-ash">
          <input
            type="checkbox"
            name="videoDataConsent"
            required
            className="mt-1 accent-signal-red"
          />
          <span>
            I understand how Vanta uses training videos and performance data as
            described in the{" "}
            <Link
              href="/video-data-use"
              className="underline hover:text-vanta-white"
            >
              Video &amp; data use
            </Link>{" "}
            explanation. Profile and video sharing stay off by default.
          </span>
        </label>

        <SubmitButton
          pendingLabel="Creating account…"
          className="mt-2"
          disabled={under13}
        >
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
