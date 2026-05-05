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
import type { Route } from "next";
import { CoachTopBar } from "@/components/nav/coach-nav";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { FormField, formReadOnlyValueClasses } from "@/components/ui/form-field";
import {
  getCoachProfileAction,
  updateCoachProfileAction,
  changeCoachPasswordAction,
  type CoachProfileData,
  type SettingsActionResult,
} from "@/app/coach/settings/actions";
import { logoutAction } from "@/app/(auth)/actions";
import { BRAND } from "@/config/brand";

// ─── Shared ───────────────────────────────────────────────────────────────────

const SETTINGS_CRUMBS = [
  { label: BRAND.nav.coach.dashboard, href: "/coach" as Route },
  { label: "Settings" },
] as const;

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
          <h2 className="label">Profile</h2>
          <p className="text-vanta-smoke text-xs mt-0.5">Name and organization shown to athletes.</p>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FormField
            id="fullName"
            label="Full name"
            name="fullName"
            defaultValue={profile.fullName}
            autoComplete="name"
            required
            labelRequiredIndicator
          />
          <FormField
            id="organizationName"
            label="Organization"
            name="organizationName"
            defaultValue={profile.organizationName ?? ""}
            placeholder="School or club name"
          />
          <FormField
            id="title"
            label="Title"
            name="title"
            defaultValue={profile.title ?? ""}
            placeholder="e.g. Speed Coach, Athletic Director"
          />
          <div>
            <p className="label" id="coach-email-label">Email</p>
            <p
              className={formReadOnlyValueClasses()}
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
          <h2 className="label">Change password</h2>
          <p className="text-vanta-smoke text-xs mt-0.5">Minimum 8 characters. Current password required.</p>
        </div>
        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FormField
            id="currentPassword"
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            placeholder="Your existing password"
            required
            labelRequiredIndicator
          />
          <FormField
            id="newPassword"
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Min. 8 characters"
            required
            labelRequiredIndicator
          />
          <FormField
            id="confirmPassword"
            label="Confirm new password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat new password"
            required
            labelRequiredIndicator
          />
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
      <div className="coach-page-shell">
        <CoachTopBar
          title="Settings"
          subtitle="Fetching profile and preferences"
          crumbs={[...SETTINGS_CRUMBS]}
        />
        <Card flush>
          <div
            className="flex flex-col gap-4 p-5"
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label="Loading coach settings"
          >
            <Skeleton className="h-4 w-32" aria-hidden />
            <SkeletonText lines={4} />
            <Skeleton className="h-10 w-full max-w-xs rounded-sm" aria-hidden />
          </div>
        </Card>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="coach-page-shell">
        <CoachTopBar title="Settings" crumbs={[...SETTINGS_CRUMBS]} />
        <EmptyState
          title="Profile not found."
          description="Your account data couldn't be loaded. Sign out and back in, or contact support."
          action={{ label: `Back to ${BRAND.nav.coach.dashboard}`, href: "/coach" }}
        />
      </div>
    );
  }

  return (
    <div className="coach-page-shell max-w-2xl">
      <CoachTopBar
        title="Settings"
        subtitle="Profile, organization, and account security"
        crumbs={[...SETTINGS_CRUMBS]}
        actions={
          <Link
            href="/coach"
            className={linkButtonClasses({ variant: "ghost", size: "sm" })}
          >
            {BRAND.nav.coach.dashboard}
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
