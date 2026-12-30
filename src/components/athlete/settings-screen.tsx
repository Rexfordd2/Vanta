"use client";

/**
 * RealSettingsScreen
 *
 * Account/profile management for authenticated athletes.
 *
 * Sections:
 *   1. Profile — display name, full name, first/last name
 *   2. Password — change password with current-password confirmation
 *   3. Privacy and data requests
 *   4. Athlete Houze sharing — pair with a one-time code, or stop sharing
 *   5. Labs — test pages: Audio test, and Voice lab when its switch is on (adults)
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
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { FormField, formReadOnlyValueClasses } from "@/components/ui/form-field";
import {
  getProfileAction,
  updateProfileAction,
  changePasswordAction,
  type ProfileData,
  type SettingsActionResult,
} from "@/app/app/settings/actions";
import {
  requestAccountDeletionAction,
  requestDataExportAction,
  type PrivacyActionResult,
} from "@/app/app/privacy-actions";
import { logoutAction } from "@/app/(auth)/actions";
import { AthleteHouzeSharingCard } from "@/components/athlete/athlete-houze-sharing-card";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/utils";
import {
  athleteMainComfortable,
  athleteMainSpaced,
} from "@/components/shell/athlete-main-classes";

// ─── Inline feedback ──────────────────────────────────────────────────────────

function InlineFeedback({
  result,
}: {
  result: SettingsActionResult | PrivacyActionResult | null;
}) {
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


function ProfileForm({ profile, solo = false }: { profile: ProfileData; solo?: boolean }) {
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
          <h2 className="label">Profile</h2>
          <p className="text-vanta-smoke text-xs mt-0.5">
            {solo ? "Name shown in the app." : "Name shown in the app and to your coach."}
          </p>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FormField
            id="displayName"
            label="Display name"
            name="displayName"
            defaultValue={profile.displayName}
            placeholder="e.g. D. Williams"
            autoComplete="nickname"
            required
            labelRequiredIndicator
          />

          <FormField
            id="fullName"
            label="Full name"
            name="fullName"
            defaultValue={profile.fullName}
            placeholder="e.g. Derrick Williams"
            autoComplete="name"
            required
            labelRequiredIndicator
          />

          <div className="grid grid-cols-2 gap-3">
            <FormField
              id="firstName"
              label="First name"
              name="firstName"
              defaultValue={profile.firstName ?? ""}
              placeholder="First"
              autoComplete="given-name"
            />
            <FormField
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
            <p className={formReadOnlyValueClasses()}>
              {profile.email}
            </p>
            <p className="text-vanta-smoke text-xs mt-1">
              {solo
                ? "Email changes require support. Contact the Vanta team."
                : "Email changes require support. Contact your coach or the Vanta team."}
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
          <h2 className="label">Change password</h2>
          <p className="text-vanta-smoke text-xs mt-0.5">
            Minimum 8 characters. You must confirm your current password.
          </p>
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

// ─── Privacy / DSAR forms ─────────────────────────────────────────────────────

function PrivacyAndDataForms() {
  const [exportResult, setExportResult] = useState<PrivacyActionResult | null>(null);
  const [deleteResult, setDeleteResult] = useState<PrivacyActionResult | null>(null);
  const [exportPending, startExport] = useTransition();
  const [deletePending, startDelete] = useTransition();

  return (
    <Card flush>
      <div className="p-4 flex flex-col gap-6">
        <div>
          <h2 className="label">Privacy &amp; data</h2>
          <p className="text-vanta-smoke text-xs mt-0.5">
            Profile and video sharing stay off by default. Deletion and export
            requests are queued for operator review — they are not instant wipes.
          </p>
        </div>

        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            setExportResult(null);
            startExport(async () => {
              setExportResult(await requestDataExportAction(formData));
            });
          }}
        >
          <label className="flex items-start gap-2 text-sm text-vanta-ash">
            <input type="checkbox" name="confirm" required className="mt-1 accent-signal-red" />
            <span>Request a copy of my account data (operator-fulfilled export).</span>
          </label>
          <InlineFeedback result={exportResult} />
          <Button type="submit" variant="secondary" fullWidth disabled={exportPending}>
            {exportPending ? "Submitting…" : "Request data export"}
          </Button>
        </form>

        <form
          className="flex flex-col gap-3 border-t border-vanta-steel pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            setDeleteResult(null);
            startDelete(async () => {
              setDeleteResult(await requestAccountDeletionAction(formData));
            });
          }}
        >
          <FormField
            id="deletionReason"
            name="reason"
            label="Deletion reason (optional)"
            placeholder="Optional context for operators"
          />
          <label className="flex items-start gap-2 text-sm text-vanta-ash">
            <input type="checkbox" name="confirm" required className="mt-1 accent-signal-red" />
            <span>
              Request account deletion. Access continues until an operator
              completes the request.
            </span>
          </label>
          <InlineFeedback result={deleteResult} />
          <Button type="submit" variant="danger" fullWidth disabled={deletePending}>
            {deletePending ? "Submitting…" : "Request account deletion"}
          </Button>
        </form>

        <p className="text-vanta-smoke text-xs">
          Video deletion for individual clips is available from session history
          where owned. See{" "}
          <a href="/video-data-use" className="underline hover:text-vanta-ash">
            Video &amp; data use
          </a>{" "}
          and{" "}
          <a href="/support" className="underline hover:text-vanta-ash">
            Support
          </a>
          .
        </p>
      </div>
    </Card>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

export interface SettingsLabs {
  /** Voice lab switch is on and the account is on the adults-only list. */
  voiceLab: boolean;
}

export function LabsCard({ labs }: { labs: SettingsLabs }) {
  const items: { href: string; title: string; detail: string; testId: string }[] = [
    {
      href: "/app/audio-test",
      title: "Audio test",
      detail: "Check the metronome and sound cues on this device's speaker.",
      testId: "labs-audio-test",
    },
  ];
  if (labs.voiceLab) {
    items.push({
      href: "/app/voice-lab",
      title: "Voice lab",
      detail: "Try voice commands by tapping or typing. The microphone stays off.",
      testId: "labs-voice-lab",
    });
  }
  return (
    <Card flush>
      <section className="p-4" aria-labelledby="settings-labs-heading" data-testid="settings-labs">
        <h2 id="settings-labs-heading" className="label">Labs</h2>
        <p className="text-vanta-smoke text-xs mt-0.5">Test pages. They may change or go away.</p>
        <ul className="mt-3 divide-y divide-edge/60">
          {items.map((item) => (
            <li key={item.href}>
              <a
                href={item.href}
                data-testid={item.testId}
                className="flex items-center justify-between gap-3 py-3 active:opacity-70"
              >
                <span className="min-w-0">
                  <span className="block text-sm text-fg">{item.title}</span>
                  <span className="block text-xs text-fg-subtle">{item.detail}</span>
                </span>
                <span aria-hidden className="shrink-0 text-fg-subtle">→</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </Card>
  );
}

/** Solo mode: a link back to the 3-tap training setup. */
export function SoloSetupCard() {
  return (
    <Card flush>
      <section className="p-4" aria-labelledby="settings-solo-heading" data-testid="settings-solo">
        <h2 id="settings-solo-heading" className="label">Your training</h2>
        <p className="text-vanta-smoke text-xs mt-0.5">Sport, goal and music. Kept on this device.</p>
        <a
          href="/app/start"
          data-testid="settings-solo-setup"
          className="mt-3 flex items-center justify-between gap-3 py-2 active:opacity-70"
        >
          <span className="text-sm text-fg">Change sport, goal or music</span>
          <span aria-hidden className="shrink-0 text-fg-subtle">→</span>
        </a>
      </section>
    </Card>
  );
}

export function RealSettingsScreen({
  labs = { voiceLab: false },
  solo = false,
}: { labs?: SettingsLabs; solo?: boolean } = {}) {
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
        <AthleteHeader title="Settings" back={{ href: "/app", label: BRAND.nav.athlete.home }} />
        <main
          className={cn(athleteMainComfortable())}
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Loading settings"
        >
          <Card flush className="border-edge bg-depth">
            <div className="flex flex-col gap-4 p-5">
              <Skeleton className="h-4 w-28" aria-hidden />
              <SkeletonText lines={3} />
              <Skeleton className="h-10 w-full rounded-sm" aria-hidden />
            </div>
          </Card>
          <Card flush className="border-edge bg-depth">
            <div className="flex flex-col gap-4 p-5">
              <Skeleton className="h-4 w-36" aria-hidden />
              <SkeletonText lines={2} />
              <Skeleton className="h-10 w-full rounded-sm" aria-hidden />
            </div>
          </Card>
        </main>
      </>
    );
  }

  if (!profile) {
    return (
      <>
        <AthleteHeader title="Settings" back={{ href: "/app", label: BRAND.nav.athlete.home }} />
        <main className={athleteMainSpaced()}>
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
      <AthleteHeader title="Settings" back={{ href: "/app", label: BRAND.nav.athlete.home }} />
      <main className={athleteMainComfortable()}>
        <ProfileForm profile={profile} solo={solo} />
        {solo ? <SoloSetupCard /> : null}
        <PasswordForm />
        <PrivacyAndDataForms />
        <AthleteHouzeSharingCard />
        <LabsCard labs={labs} />

        <div className="pt-2 pb-6 flex flex-col items-center gap-3">
          <form action={logoutAction} className="w-full">
            <Button type="submit" variant="ghost" fullWidth>
              Sign out
            </Button>
          </form>
          <p className="text-vanta-smoke text-xs text-center">
            Account deletion and data export requests are submitted above and
            processed by operators. Support:{" "}
            <a href="/support" className="underline hover:text-vanta-ash">
              /support
            </a>
            .
          </p>
        </div>
      </main>
    </>
  );
}
