"use client";

/**
 * RealSettingsScreen
 *
 * Account/profile management for authenticated athletes.
 *
 * Sections:
 *   1. Profile — display name, full name, first/last name
 *   2. Password — change password with current-password confirmation
 *
 * Each section is an independent form with its own submit button, loading
 * state, and inline success/error feedback. The page itself has a single
 * data-load phase on mount.
 */

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  getProfileAction,
  updateProfileAction,
  changePasswordAction,
  type ProfileData,
  type SettingsActionResult,
} from "@/app/app/settings/actions";
import { logoutAction } from "@/app/(auth)/actions";

// ─── Inline feedback ──────────────────────────────────────────────────────────

function InlineFeedback({ result }: { result: SettingsActionResult | null }) {
  if (!result) return null;
  const ok = result.ok;

  return (
    <div
      role={ok ? "status" : "alert"}
      aria-live={ok ? "polite" : "assertive"}
      className={`rounded-sm px-3 py-2.5 text-sm ${
        ok
          ? "border border-signal-green/30 bg-signal-green/10 text-signal-green"
          : "border border-signal-red/30 bg-signal-red/10 text-signal-red"
      }`}
    >
      {ok ? result.message : result.error}
    </div>
  );
}

// ─── Input ────────────────────────────────────────────────────────────────────

function Field({
  id,
  label,
  name,
  type = "text",
  defaultValue,
  autoComplete,
  placeholder,
  required,
}: {
  id: string;
  label: string;
  name: string;
  type?: string;
  defaultValue?: string;
  autoComplete?: string;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="label">
        {label}
        {required && <span className="text-signal-red ml-0.5">*</span>}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
      />
    </div>
  );
}

// ─── Profile form ─────────────────────────────────────────────────────────────

function ProfileForm({ profile }: { profile: ProfileData }) {
  const [result, setResult] = useState<SettingsActionResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setResult(null);

    startTransition(async () => {
      const res = await updateProfileAction(formData);
      setResult(res);
    });
  }

  return (
    <Card flush>
      <div className="p-4 flex flex-col gap-4">
        <div>
          <p className="label">Profile</p>
          <p className="text-vanta-smoke text-xs mt-0.5">
            Name shown in the app and to your coach.
          </p>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Field
            id="displayName"
            label="Display name"
            name="displayName"
            defaultValue={profile.displayName}
            placeholder="e.g. D. Williams"
            autoComplete="nickname"
            required
          />

          <Field
            id="fullName"
            label="Full name"
            name="fullName"
            defaultValue={profile.fullName}
            placeholder="e.g. Derrick Williams"
            autoComplete="name"
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Field
              id="firstName"
              label="First name"
              name="firstName"
              defaultValue={profile.firstName ?? ""}
              placeholder="First"
              autoComplete="given-name"
            />
            <Field
              id="lastName"
              label="Last name"
              name="lastName"
              defaultValue={profile.lastName ?? ""}
              placeholder="Last"
              autoComplete="family-name"
            />
          </div>

          <div role="group" aria-labelledby="settings-email-label">
            <p id="settings-email-label" className="label">
              Email
            </p>
            <p className="mt-1 px-4 py-3 bg-vanta-obsidian/50 border border-vanta-steel/40 rounded-sm text-vanta-smoke text-sm select-all">
              {profile.email}
            </p>
            <p className="text-vanta-smoke text-xs mt-1">
              Email changes require support. Contact your coach or the Vanta team.
            </p>
          </div>

          <InlineFeedback result={result} />

          <Button
            type="submit"
            variant="primary"
            fullWidth
            disabled={isPending}
            aria-busy={isPending}
          >
            {isPending ? (
              <span className="flex items-center gap-2">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                Saving…
              </span>
            ) : (
              "Save profile"
            )}
          </Button>
        </form>
      </div>
    </Card>
  );
}

// ─── Password form ────────────────────────────────────────────────────────────

function PasswordForm() {
  const [result, setResult] = useState<SettingsActionResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setResult(null);

    startTransition(async () => {
      const res = await changePasswordAction(formData);
      setResult(res);
      if (res.ok) {
        formRef.current?.reset();
      }
    });
  }

  return (
    <Card flush>
      <div className="p-4 flex flex-col gap-4">
        <div>
          <p className="label">Change password</p>
          <p className="text-vanta-smoke text-xs mt-0.5">
            Minimum 8 characters. You must confirm your current password.
          </p>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Field
            id="currentPassword"
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            placeholder="Your existing password"
            required
          />

          <Field
            id="newPassword"
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Min. 8 characters"
            required
          />

          <Field
            id="confirmPassword"
            label="Confirm new password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat new password"
            required
          />

          <InlineFeedback result={result} />

          <Button
            type="submit"
            variant="primary"
            fullWidth
            disabled={isPending}
            aria-busy={isPending}
          >
            {isPending ? (
              <span className="flex items-center gap-2">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                Updating…
              </span>
            ) : (
              "Update password"
            )}
          </Button>
        </form>
      </div>
    </Card>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

export function RealSettingsScreen() {
  const [profile, setProfile] = useState<ProfileData | null | "loading">("loading");

  const load = useCallback(async () => {
    const data = await getProfileAction();
    setProfile(data);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (profile === "loading") {
    return (
      <>
        <AthleteHeader title="Settings" back={{ href: "/app", label: "Home" }} />
        <main
          className="flex-1 px-4 py-8 flex flex-col items-center justify-center gap-4"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div
            className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse"
            aria-hidden="true"
          />
          <p className="text-vanta-smoke text-sm">Loading settings…</p>
        </main>
      </>
    );
  }

  if (!profile) {
    return (
      <>
        <AthleteHeader title="Settings" back={{ href: "/app", label: "Home" }} />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="Profile not found."
            description="Your account data couldn't be loaded. Sign out and back in, or contact support."
            action={{ label: "Back to home", href: "/app" }}
          />
        </main>
      </>
    );
  }

  return (
    <>
      <AthleteHeader title="Settings" back={{ href: "/app", label: "Home" }} />
      <main className="flex-1 px-4 py-6 flex flex-col gap-5">
        <ProfileForm profile={profile} />
        <PasswordForm />

        <div className="pt-2 pb-6 flex flex-col items-center gap-3">
          <form action={logoutAction} className="w-full">
            <Button type="submit" variant="ghost" fullWidth>
              Sign out
            </Button>
          </form>
          <p className="text-vanta-smoke text-xs text-center">
            To delete your account, contact support.
          </p>
        </div>
      </main>
    </>
  );
}
