"use client";

/**
 * CoachSettingsScreen
 *
 * Profile and password management for authenticated coaches.
 * Sections:
 *   1. Profile — full name, organization, title
 *   2. Password — change with current-password confirmation
 */

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CoachTopBar } from "@/components/nav/coach-nav";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  getCoachProfileAction,
  updateCoachProfileAction,
  changeCoachPasswordAction,
  type CoachProfileData,
  type SettingsActionResult,
} from "@/app/coach/settings/actions";
import { logoutAction } from "@/app/(auth)/actions";

// ─── Shared ───────────────────────────────────────────────────────────────────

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
        className="w-full px-4 py-2.5 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
      />
    </div>
  );
}

// ─── Profile form ─────────────────────────────────────────────────────────────

function ProfileForm({ profile }: { profile: CoachProfileData }) {
  const [result, setResult] = useState<SettingsActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setResult(null);
    startTransition(async () => {
      setResult(await updateCoachProfileAction(formData));
    });
  }

  return (
    <Card flush>
      <div className="p-5 flex flex-col gap-4">
        <div>
          <p className="label">Profile</p>
          <p className="text-vanta-smoke text-xs mt-0.5">Name and organization shown to athletes.</p>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Field id="fullName" label="Full name" name="fullName" defaultValue={profile.fullName} autoComplete="name" required />
          <Field id="organizationName" label="Organization" name="organizationName" defaultValue={profile.organizationName ?? ""} placeholder="School or club name" />
          <Field id="title" label="Title" name="title" defaultValue={profile.title ?? ""} placeholder="e.g. Speed Coach, Athletic Director" />
          <div>
            <p className="label" id="coach-email-label">Email</p>
            <p
              className="mt-1 px-4 py-2.5 bg-vanta-obsidian/50 border border-vanta-steel/40 rounded-sm text-vanta-smoke text-sm select-all"
              aria-labelledby="coach-email-label"
              role="note"
            >
              {profile.email}
            </p>
            <p className="text-vanta-smoke text-xs mt-1">Email changes require support.</p>
          </div>
          <InlineFeedback result={result} />
          <Button
            type="submit"
            variant="coach"
            fullWidth
            disabled={isPending}
            aria-busy={isPending}
          >
            {isPending ? (
              <span className="flex items-center gap-2">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                Saving…
              </span>
            ) : "Save profile"}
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
      const res = await changeCoachPasswordAction(formData);
      setResult(res);
      if (res.ok) formRef.current?.reset();
    });
  }

  return (
    <Card flush>
      <div className="p-5 flex flex-col gap-4">
        <div>
          <p className="label">Change password</p>
          <p className="text-vanta-smoke text-xs mt-0.5">Minimum 8 characters. Current password required.</p>
        </div>
        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Field id="currentPassword" label="Current password" name="currentPassword" type="password" autoComplete="current-password" placeholder="Your existing password" required />
          <Field id="newPassword" label="New password" name="newPassword" type="password" autoComplete="new-password" placeholder="Min. 8 characters" required />
          <Field id="confirmPassword" label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" placeholder="Repeat new password" required />
          <InlineFeedback result={result} />
          <Button
            type="submit"
            variant="coach"
            fullWidth
            disabled={isPending}
            aria-busy={isPending}
          >
            {isPending ? (
              <span className="flex items-center gap-2">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                Updating…
              </span>
            ) : "Update password"}
          </Button>
        </form>
      </div>
    </Card>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

export function CoachSettingsScreen() {
  const [profile, setProfile] = useState<CoachProfileData | null | "loading">("loading");

  const load = useCallback(async () => {
    setProfile(await getCoachProfileAction());
  }, []);

  useEffect(() => { load(); }, [load]);

  if (profile === "loading") {
    return (
      <div className="p-6 lg:p-10">
        <CoachTopBar title="Settings" subtitle="Loading your profile…" />
        <Card flush>
          <div
            className="p-5 flex items-center gap-3"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <div
              className="h-5 w-5 rounded-full border-2 border-signal-blue border-t-transparent animate-spin"
              aria-hidden="true"
            />
            <p className="text-vanta-smoke text-sm">Loading settings…</p>
          </div>
        </Card>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="p-6 lg:p-10">
        <CoachTopBar title="Settings" />
        <EmptyState
          title="Profile not found."
          description="Your account data couldn't be loaded. Sign out and back in, or contact support."
          action={{ label: "Back to dashboard", href: "/coach" }}
        />
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-10 max-w-2xl">
      <CoachTopBar
        title="Settings"
        subtitle="Profile, organization, and account security"
        actions={
          <Link
            href="/coach"
            className={linkButtonClasses({ variant: "ghost", size: "sm" })}
          >
            Back
          </Link>
        }
      />
      <div className="flex flex-col gap-5">
        <ProfileForm profile={profile} />
        <PasswordForm />
        <div className="flex flex-col items-center gap-3 pb-4">
          <form action={logoutAction} className="w-full">
            <Button type="submit" variant="ghost" fullWidth>
              Sign out
            </Button>
          </form>
          <p className="text-vanta-smoke text-xs text-center">
            To delete your account, contact support.
          </p>
        </div>
      </div>
    </div>
  );
}
