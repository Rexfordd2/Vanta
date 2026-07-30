"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, Play, Target, TrendingUp } from "lucide-react";
import { CoachTopBar } from "@/components/nav/coach-nav";
import { useCoachWorkspace } from "@/components/coach/coach-workspace-provider";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { Badge, ConfidenceBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCell, MetricGrid, MetricRow } from "@/components/ui/metric-row";
import { ScoreChip } from "@/components/ui/score-chip";
import { BRAND, COPY } from "@/config/brand";
import { track } from "@/lib/analytics";
import {
  getEffectiveRepView,
  getFaultOptions,
  getMovementLabel,
  getMovementTarget,
  type CoachReviewState,
} from "@/lib/coach-workspace";
import { getCuesForFault } from "@/modules/cues/library";
import {
  getRepVideoUrlAction,
  listRepCoachCommentsAction,
  listAthleteCoachCommentsAction,
  createRepCoachCommentAction,
  type CoachCommentDto,
} from "@/app/coach/actions";
import type { CoachRepRecord } from "@/lib/coach-workspace";
import {
  getLoadVelocityContext,
  getVelocityInterpretation,
  getVelocitySourceLabel,
  getVelocityUnavailableReason,
} from "@/lib/analysis/velocity-copy";
import { validateInviteEmail, type InviteApiResponse } from "@/lib/coach/invite-validation";
import { cn } from "@/lib/utils";
import {
  formControlInputCompactClasses,
  formControlNativeSelectClasses,
  formControlTextareaClasses,
  formControlTextareaCompactClasses,
} from "@/components/ui/form-field";
import {
  deriveCoachRosterRow,
  type CoachRosterStatus,
} from "@/lib/coach/roster-status";
import { getReviewPriorityScore } from "@/lib/coach/review-priority";
import { getTeamProgressSnapshot } from "@/lib/coach/team-progress";
import { CoachReportPreview } from "@/components/coach/report-preview";
import { buildCoachReportData } from "@/lib/coach/report-data";

/**
 * VideoThumb — loads a signed URL for a clip rep and renders either a video
 * element (autoplay muted loop for preview) or a static Play placeholder when
 * no video is stored for the rep.
 */
function VideoThumb({ rep }: { rep: CoachRepRecord }) {
  const [url, setUrl] = useState<string | null | "loading">("loading");

  useEffect(() => {
    if (!rep.videoPath) { setUrl(null); return; }
    let cancelled = false;
    getRepVideoUrlAction(rep.repId)
      .then((u) => { if (!cancelled) setUrl(u); })
      .catch(() => { if (!cancelled) setUrl(null); });
    return () => { cancelled = true; };
  }, [rep.repId, rep.videoPath]);

  if (url === "loading") {
    return (
      <div className="aspect-video bg-vanta-black flex items-center justify-center">
        <div className="h-5 w-5 rounded-full border-2 border-vanta-ash border-t-transparent animate-spin" />
      </div>
    );
  }

  if (url) {
    const playVideo = (e: React.SyntheticEvent<HTMLVideoElement>) =>
      (e.currentTarget as HTMLVideoElement).play();
    const resetVideo = (e: React.SyntheticEvent<HTMLVideoElement>) => {
      (e.currentTarget as HTMLVideoElement).pause();
      (e.currentTarget as HTMLVideoElement).currentTime = 0;
    };
    return (
      <video
        src={url}
        muted
        playsInline
        loop
        preload="metadata"
        tabIndex={0}
        aria-label={`${rep.clipLabel ?? "Rep"} video preview — focus or hover to play`}
        className="w-full aspect-video object-cover bg-vanta-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        onMouseEnter={playVideo}
        onMouseLeave={resetVideo}
        onFocus={playVideo}
        onBlur={resetVideo}
      />
    );
  }

  return (
    <div className="aspect-video bg-vanta-black flex items-center justify-center">
      <div className="flex items-center gap-2 text-vanta-ash">
        <Play className="w-4 h-4" />
        <span className="text-xs font-mono uppercase tracking-widest">
          {rep.clipLabel}
        </span>
      </div>
    </div>
  );
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function getRosterStatusBadge(status: CoachRosterStatus) {
  if (status === "pending_review") {
    return { label: "Pending review", variant: "low-confidence" as const };
  }
  if (status === "active") {
    return { label: "Active", variant: "success" as const };
  }
  if (status === "invited") {
    return { label: "Invited", variant: "info" as const };
  }
  return { label: "Inactive", variant: "default" as const };
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function average(values: number[]) {
  return values.length
    ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
    : 0;
}

function getReviewBadgeVariant(status: CoachReviewState) {
  if (status === "pending") {
    return "low-confidence" as const;
  }
  if (status === "overridden") {
    return "coach" as const;
  }
  return "success" as const;
}

function getReviewBadgeLabel(status: CoachReviewState) {
  if (status === "pending") {
    return "Awaiting review";
  }
  if (status === "overridden") {
    return "Overridden";
  }
  return "Approved";
}

function getScoreTone(score: number | null) {
  if (score === null) {
    return "bg-depth text-fg-muted border-edge";
  }
  if (score >= 75) {
    return "bg-signal-blue/10 text-signal-blue border-signal-blue/30";
  }
  if (score >= 55) {
    return "bg-signal-amber/10 text-signal-amber border-signal-amber/30";
  }
  return "bg-signal-red/10 text-signal-red border-signal-red/30";
}

function formatLoadLabel(
  loadInput: { value: number | null; unit: string | null; isBodyweight: boolean } | null | undefined
) {
  if (!loadInput) return null;
  if (loadInput.isBodyweight) return "Bodyweight";
  if (loadInput.value != null && loadInput.unit) return `${loadInput.value} ${loadInput.unit}`;
  return null;
}

function LoadingScreen({ title }: { title: string }) {
  return (
    <div className="coach-page-shell">
      <CoachTopBar title={title} subtitle="Loading Coach OS…" />
      <Card flush className="overflow-hidden">
        <div
          className="flex flex-col gap-4 p-5 sm:p-6"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <Badge variant="coach">Coach view</Badge>
          <p className="text-lg font-medium text-fg">Pulling the latest rep context.</p>
          <div className="h-2 overflow-hidden rounded-sm bg-edge/55" aria-hidden="true">
            <div className="h-full w-1/2 animate-pulse bg-signal-blue" />
          </div>
        </div>
      </Card>
    </div>
  );
}

function ScoreTrend({ data }: { data: Array<{ label: string; score: number }> }) {
  if (data.length === 0) {
    return (
      <EmptyState
        title="No trend yet."
        description="A few scored reps will turn this into a clear improvement line."
        compact
      />
    );
  }

  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid stroke="#1C1C1C" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "#8A8A8A", fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis
            domain={[0, 100]}
            tick={{ fill: "#8A8A8A", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: "#111111",
              border: "1px solid #2A2A2A",
              color: "#F5F5F5",
            }}
          />
          <Line
            type="monotone"
            dataKey="score"
            stroke="#457B9D"
            strokeWidth={2}
            dot={{ r: 4, fill: "#457B9D" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function ReviewList() {
  const { dashboard, state } = useCoachWorkspace();

  if (!dashboard || !state || dashboard.recentUploadsAwaitingReview.length === 0) {
    return (
      <EmptyState
        title={COPY.coach.noReviewItems}
        description="New low-confidence uploads will land here for quick coach review."
        compact
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {dashboard.recentUploadsAwaitingReview.map((item) => {
        const athleteName =
          state.athletes.find((athlete) => athlete.id === item.rep.athleteId)?.name ?? "Athlete";
        return (
          <Link
            key={item.rep.repId}
            href={`/coach/review/${item.rep.repId}`}
            aria-label={`Review ${athleteName} — ${getMovementLabel(item.rep.movementId)}, score ${item.score ?? "pending"}`}
          >
            <Card flush interactive accent="amber">
                <div className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-fg">
                      {athleteName}
                    </p>
                    <Badge variant="low-confidence">
                      {item.rep.result.confidenceScore} confidence
                    </Badge>
                  </div>
                  <p className="text-xs text-fg-muted">
                    {getMovementLabel(item.rep.movementId)} · {item.fault?.name ?? "No fault tagged"} · {formatDateTime(item.rep.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <ScoreChip score={item.score} size="sm" />
                  <span className="font-mono text-xs uppercase tracking-[0.12em] text-signal-blue" aria-hidden="true">
                    Review →
                  </span>
                </div>
              </div>
            </Card>
          </Link>
        );
      })}
    </div>
  );
}

function CoachInviteAthleteCard({
  onInviteSuccess,
  className,
}: {
  onInviteSuccess?: () => void;
  className?: string;
}) {
  const { registerPendingInvite, coachWorkspaceReloading } = useCoachWorkspace();
  const [athleteDisplayName, setAthleteDisplayName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteState, setInviteState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);

  async function sendInvite() {
    const validation = validateInviteEmail(inviteEmail);
    if (!validation.ok) {
      setInviteState("error");
      setInviteMessage("Enter a valid athlete email address before sending.");
      return;
    }
    setInviteState("sending");
    setInviteMessage(null);
    try {
      const res = await fetch("/api/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: validation.email }),
      });
      const body = (await res.json()) as InviteApiResponse;
      if (!res.ok || !body.invited) {
        setInviteState("error");
        setInviteMessage(body.message ?? "Unable to send invite.");
        return;
      }
      registerPendingInvite({
        email: body.email ?? validation.email,
        displayName: athleteDisplayName.trim() || null,
      });
      track("athlete_invited", { source: "coach_roster" });
      setInviteState("sent");
      setInviteMessage("Invite sent. They also appear below as Invited until they finish signup.");
      setInviteEmail("");
      setAthleteDisplayName("");
      onInviteSuccess?.();
    } catch {
      setInviteState("error");
      setInviteMessage("Network error while sending invite.");
    }
  }

  const isBusy = inviteState === "sending" || coachWorkspaceReloading;

  return (
    <Card flush className={cn("mb-6", className)}>
      <div className="p-4 flex flex-col gap-3" aria-busy={isBusy}>
        <p className="label">Add athlete</p>
        <p className="text-xs text-fg-muted">
          Send an invite to their email. They will set a password, then appear as an active roster member automatically.
        </p>
        <input
          type="text"
          placeholder="Athlete name (optional)"
          value={athleteDisplayName}
          maxLength={120}
          autoComplete="name"
          onChange={(event) => {
            setAthleteDisplayName(event.target.value);
            if (inviteState !== "idle") {
              setInviteState("idle");
              setInviteMessage(null);
            }
          }}
          className={cn(formControlInputCompactClasses())}
        />
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="email"
            placeholder="athlete@email.com"
            value={inviteEmail}
            maxLength={254}
            autoComplete="email"
            onChange={(event) => {
              setInviteEmail(event.target.value);
              if (inviteState !== "idle") {
                setInviteState("idle");
                setInviteMessage(null);
              }
            }}
            className={cn("flex-1", formControlInputCompactClasses())}
          />
          <Button
            type="button"
            variant="coach"
            onClick={() => void sendInvite()}
            disabled={isBusy}
          >
            {inviteState === "sending" ? "Sending…" : "Send invite"}
          </Button>
        </div>
        {coachWorkspaceReloading && inviteState !== "sending" && (
          <p className="text-xs text-fg-muted">Refreshing roster…</p>
        )}
        {inviteMessage && (
          <p
            role={inviteState === "error" ? "alert" : "status"}
            className={`text-xs ${inviteState === "error" ? "text-signal-red" : "text-signal-green"}`}
          >
            {inviteMessage}
          </p>
        )}
      </div>
    </Card>
  );
}

export function CoachDashboardScreen() {
  const {
    state,
    ready,
    dashboard,
    reloadCoachWorkspace,
    pendingInvites,
  } = useCoachWorkspace();

  if (!ready || !state || !dashboard) {
    return <LoadingScreen title={BRAND.nav.coach.dashboard} />;
  }

  const rosterIncludingPendingCount = state.athletes.length + pendingInvites.length;

  const teamProgress = getTeamProgressSnapshot(state);
  const teamAverageLabel =
    teamProgress.averageMovementScore.value ?? teamProgress.averageMovementScore.fallbackLabel ?? "—";
  const topIssueLabel =
    teamProgress.mostCommonTopIssue.value ?? teamProgress.mostCommonTopIssue.fallbackLabel ?? "Not enough data yet";

  return (
    <div className="coach-page-shell">
      <CoachTopBar
        title="Coach OS"
        subtitle={`${state.teamName} · command center for roster, queue, and trends`}
        actions={
          <Link
            href="/coach/review"
            className={linkButtonClasses({ variant: "coach", size: "sm" })}
          >
            Open queue
          </Link>
        }
      />

      <CoachInviteAthleteCard onInviteSuccess={reloadCoachWorkspace} />

      <MetricGrid className="mb-8 lg:grid-cols-5">
        <MetricCell label="Total roster" value={rosterIncludingPendingCount} />
        <MetricCell label="Active athletes" value={teamProgress.activeAthletes.value ?? 0} />
        <MetricCell label="Awaiting signup" value={pendingInvites.length} />
        <MetricCell label="Athletes pending review" value={teamProgress.athletesPendingReview.value ?? 0} />
        <MetricCell label="Total submitted analyses" value={teamProgress.totalSubmittedAnalyses.value ?? 0} />
      </MetricGrid>

      {pendingInvites.length > 0 ? (
        <Card flush className="mb-6 overflow-hidden border border-edge/45">
          <div className="p-4 sm:p-5">
            <p className="label mb-3">Invited · awaiting signup</p>
            <ul className="flex flex-col gap-2">
              {pendingInvites.slice(0, 6).map((invite) => (
                <li
                  key={invite.email.toLowerCase()}
                  className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-fg"
                >
                  <span className="font-medium text-vanta-white">
                    {invite.displayName ??
                      invite.email.split("@")[0]?.replace(/\./g, " ") ??
                      invite.email}
                  </span>
                  <span className="text-xs text-fg-muted">
                    {invite.email} · Sent {formatDate(invite.invitedAt)}
                  </span>
                </li>
              ))}
            </ul>
            {pendingInvites.length > 6 && (
              <p className="text-xs text-fg-muted mt-2">
                And {pendingInvites.length - 6} more — see{" "}
                <Link href="/coach/athletes" className="text-signal-blue hover:underline">
                  Roster
                </Link>
              </p>
            )}
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="flex flex-col gap-8 lg:col-span-2">
          <Card flush accent="blue" className="overflow-hidden">
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
              <div className="min-w-0 space-y-2">
                <Badge variant="coach" className="mb-1">
                  Roster signal
                </Badge>
                <p className="text-xl font-semibold leading-snug text-fg sm:text-2xl">
                  {dashboard.pendingReviewCount} uploads need a coach decision, while{" "}
                  {teamProgress.topImprovingAthlete.value?.athleteName ?? "the roster"} is already trending up.
                </p>
                <p className="text-sm leading-relaxed text-fg-muted">
                  See who needs eyes now, who is improving fastest, and where the room keeps leaking movement quality.
                </p>
              </div>
              <TrendingUp className="h-6 w-6 shrink-0 text-signal-blue" />
            </div>
          </Card>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="label">Recent uploads awaiting review</p>
              <Link
                href="/coach/review"
                className={cn(
                  "font-mono text-xs uppercase tracking-[0.12em] text-fg-muted transition-colors hover:text-fg",
                  "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/90 focus-visible:ring-offset-2 focus-visible:ring-offset-depth"
                )}
              >
                All →
              </Link>
            </div>
            <ReviewList />
          </div>

          <Card flush className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <p className="label mb-4">Team progress snapshot</p>
              <MetricRow label="Average movement score" value={teamAverageLabel} />
              <MetricRow label="Most common top issue" value={topIssueLabel} />
              <MetricRow
                label="Top improving athlete"
                value={
                  teamProgress.topImprovingAthlete.value
                    ? `${teamProgress.topImprovingAthlete.value.athleteName} (+${teamProgress.topImprovingAthlete.value.delta})`
                    : "Not enough data yet"
                }
              />
            </div>
          </Card>

          <Card flush className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <p className="label mb-4">Most common faults across athletes</p>
              <div className="flex flex-col gap-3">
                {dashboard.commonFaults.map((fault) => (
                  <div key={fault.name} className="flex items-center gap-3">
                    <div className="w-40 text-sm text-fg-muted">{fault.name}</div>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-edge/70">
                      <div
                        className="h-full rounded-full bg-signal-red"
                        style={{ width: `${Math.min(100, fault.count * 18)}%` }}
                      />
                    </div>
                    <span className="w-6 text-right font-mono text-sm text-fg">
                      {fault.count}
                    </span>
                  </div>
                ))}
                {dashboard.commonFaults.length === 0 && (
                  <p className="text-xs text-fg-muted">Not enough data yet</p>
                )}
              </div>
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-8">
          <Card flush className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <p className="label mb-4">Recent review activity</p>
              <div className="flex flex-col gap-3">
                {teamProgress.recentReviewActivity.map((item) => (
                  <div key={`${item.repId}-${item.reviewedAt}`} className="border-b border-edge/45 pb-3 last:border-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-fg">{item.athleteName}</p>
                        <p className="text-xs text-fg-muted">{formatDateTime(item.reviewedAt)}</p>
                      </div>
                      <Badge variant={item.status === "overridden" ? "warning" : "success"}>
                        {item.status}
                      </Badge>
                    </div>
                  </div>
                ))}
                {teamProgress.recentReviewActivity.length === 0 && (
                  <p className="text-xs text-fg-muted">Not enough data yet</p>
                )}
              </div>
            </div>
          </Card>

          <Card flush className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <p className="label mb-4">Low-score attention list</p>
              <div className="flex flex-col gap-3">
                {teamProgress.lowScoreAttentionList.map((item) => (
                  <div key={item.athleteId} className="border-b border-edge/45 pb-3 last:border-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-fg">{item.athleteName}</p>
                        <p className="text-xs text-fg-muted">
                          {item.topIssue ?? "No repeated issue yet"}
                        </p>
                      </div>
                      <span className="font-mono text-sm text-signal-amber">{item.latestScore}</span>
                    </div>
                  </div>
                ))}
                {teamProgress.lowScoreAttentionList.length === 0 && (
                  <p className="text-xs text-fg-muted">Not enough data yet</p>
                )}
              </div>
            </div>
          </Card>

          <Card flush className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <p className="label mb-4">Mission completion summary</p>
              <div className="flex flex-col gap-3">
                {dashboard.missionSummary.map((item) => (
                  <MetricRow key={item.label} label={item.label} value={item.value} />
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function CoachAthletesScreen() {
  const {
    ready,
    athleteSummaries,
    dashboard,
    reloadCoachWorkspace,
    pendingInvites,
    coachWorkspaceReloading,
    state,
  } = useCoachWorkspace();

  if (!ready || !dashboard || !state) {
    return <LoadingScreen title={BRAND.nav.coach.roster} />;
  }

  const rosterHeadlineCount = athleteSummaries.length + pendingInvites.length;

  return (
    <div className="coach-page-shell">
      <CoachTopBar
        title={BRAND.nav.coach.roster}
        subtitle="Who needs review, who is improving, and who needs a tighter mission"
        crumbs={[
          { label: BRAND.nav.coach.dashboard, href: "/coach" },
          { label: BRAND.nav.coach.roster },
        ]}
      />

      <CoachInviteAthleteCard onInviteSuccess={reloadCoachWorkspace} />

      {coachWorkspaceReloading ? (
        <p className="text-xs text-fg-muted mb-2" role="status">
          Updating roster…
        </p>
      ) : null}

      <MetricGrid className="mb-8">
        <MetricCell label="Roster" value={rosterHeadlineCount} />
        <MetricCell label="Pending reviews" value={dashboard.pendingReviewCount} />
        <MetricCell
          label="Avg athlete score"
          value={average(athleteSummaries.map((item) => item.averageScore ?? 0))}
        />
        <MetricCell label="On-track missions" value={athleteSummaries.filter((item) => (item.activeMission?.completionRate ?? 0) >= 60).length} />
      </MetricGrid>

      <div className="flex flex-col gap-4">
        {pendingInvites.map((invite) => {
          const label =
            invite.displayName ??
            invite.email.split("@")[0]?.replace(/\./g, " ") ??
            invite.email;
          const rosterRow = deriveCoachRosterRow({
            athleteId: null,
            name: label,
            inviteStatus: "invited",
            relationshipStatus: "connected",
            lastUploadAt: null,
            pendingReviewCount: 0,
            latestMovementScore: null,
            latestTopIssue: null,
          });
          const statusBadge = getRosterStatusBadge(rosterRow.status);

          return (
            <Card key={invite.email.toLowerCase()} flush accent="blue" className="opacity-95">
              <div className="p-4 grid grid-cols-1 lg:grid-cols-5 gap-4 items-center">
                <div>
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <p className="text-vanta-white text-base font-medium">{label}</p>
                    <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                  </div>
                  <p className="text-vanta-smoke text-xs">{invite.email}</p>
                  <p className="text-vanta-smoke text-xs mt-1">
                    Invite sent {formatDate(invite.invitedAt)} · Awaiting signup
                  </p>
                </div>
                <MetricCell label="Last rep" value="—" />
                <MetricCell label="Best" value="—" />
                <MetricCell label="Trend" value="—" />
                <div>
                  <p className="text-vanta-ash text-sm">
                    After they accept the invite, reps and scores show up here.
                  </p>
                </div>
              </div>
            </Card>
          );
        })}

        {athleteSummaries.map((item) => {
          const rosterRow = deriveCoachRosterRow({
            athleteId: item.athlete.id,
            name: item.athlete.name,
            relationshipStatus: "connected",
            lastUploadAt: item.latestRep?.rep.createdAt ?? null,
            pendingReviewCount: item.reviewCount,
            latestMovementScore: item.latestRep?.score ?? null,
            latestTopIssue: item.latestRep?.rep.topIssue ?? item.recurringFault ?? null,
          });
          const statusBadge = getRosterStatusBadge(rosterRow.status);

          return (
            <Link key={item.athlete.id} href={`/coach/athletes/${item.athlete.id}`}>
              <Card flush interactive accent={item.reviewCount > 0 ? "amber" : "blue"}>
              <div className="p-4 grid grid-cols-1 lg:grid-cols-5 gap-4 items-center">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <p className="text-vanta-white text-base font-medium">{item.athlete.name}</p>
                    <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                    {item.reviewCount > 0 && (
                      <Badge variant="low-confidence">{item.reviewCount} needs review</Badge>
                    )}
                  </div>
                  <p className="text-vanta-smoke text-xs">
                    {item.athlete.position} · Class {item.athlete.classYear} · {item.athlete.sport}
                  </p>
                </div>
                <MetricCell label="Last rep" value={item.latestRep?.score ?? "—"} />
                <MetricCell label="Best" value={item.bestScore ?? "—"} />
                <MetricCell label="Trend" value={`${item.deltaFromBaseline >= 0 ? "+" : ""}${item.deltaFromBaseline}`} />
                <div>
                  <p className="text-vanta-ash text-sm">{item.recurringFault ?? "No recurring fault"}</p>
                  <p className="text-vanta-smoke text-xs mt-1">
                    Mission {item.activeMission?.targetScore ?? getMovementTarget(item.athlete.primaryMovementId)}+ · Consistency {item.consistencyIndex}
                  </p>
                </div>
              </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function CoachAthleteDetailScreen({ athleteId }: { athleteId: string }) {
  const { ready, getAthleteDetail, updateMission, assignMission, saveAthleteNote } =
    useCoachWorkspace();
  const detail = getAthleteDetail(athleteId);
  const [note, setNote] = useState("");
  const [athleteComments, setAthleteComments] = useState<CoachCommentDto[]>([]);

  useEffect(() => {
    setNote(detail?.latestNote ?? "");
  }, [detail?.latestNote]);

  useEffect(() => {
    if (!detail) {
      setAthleteComments([]);
      return;
    }
    let cancelled = false;
    listAthleteCoachCommentsAction(detail.athlete.id)
      .then((comments) => {
        if (!cancelled) {
          setAthleteComments(comments);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAthleteComments([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [detail]);

  if (!ready) {
    return <LoadingScreen title="Athlete" />;
  }

  if (!detail) {
    return (
      <div className="coach-page-shell">
        <EmptyState title="Athlete not found." action={{ label: "Back to roster", href: "/coach/athletes" }} />
      </div>
    );
  }

  const pendingRep = detail.reps.find((rep) => rep.status === "pending");
  const activeMission = detail.activeMission;
  const rosterRow = deriveCoachRosterRow({
    athleteId: detail.athlete.id,
    name: detail.athlete.name,
    email: detail.athlete.email ?? null,
    relationshipStatus: "connected",
    lastUploadAt: detail.summary.latestRep?.rep.createdAt ?? null,
    pendingReviewCount: detail.summary.reviewCount,
    latestMovementScore: detail.summary.latestRep?.score ?? null,
    latestTopIssue: detail.summary.latestRep?.rep.topIssue ?? detail.recurringFault ?? null,
  });
  const statusBadge = getRosterStatusBadge(rosterRow.status);
  const latestRep = detail.summary.latestRep;
  const latestCoachingPriority = latestRep?.rep.coachingNote?.topPriority ?? "Not enough data yet";
  const velocitySummary =
    latestRep?.rep.velocityMetrics?.avgConcentricMps != null
      ? `${latestRep.rep.velocityMetrics.avgConcentricMps.toFixed(2)} m/s avg`
      : "Not enough data yet";

  return (
    <div className="coach-page-shell">
      <CoachTopBar
        title={detail.athlete.name}
        subtitle={`${detail.athlete.position} · ${detail.athlete.team}`}
        crumbs={[
          { label: BRAND.nav.coach.dashboard, href: "/coach" },
          { label: BRAND.nav.coach.roster, href: "/coach/athletes" },
        ]}
        actions={
          <div className="flex gap-2">
            {pendingRep && (
              <Link
                href={`/coach/review/${pendingRep.rep.repId}`}
                className={linkButtonClasses({ variant: "coach", size: "sm" })}
              >
                Review latest
              </Link>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => assignMission(detail.athlete.id)}
            >
              Assign fresh mission
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col gap-6">
          <Card flush accent="blue">
            <div className="p-4 flex items-start justify-between gap-4">
              <div>
                <Badge variant="coach" className="mb-2">
                  Improvement story
                </Badge>
                <p className="text-vanta-white text-xl font-semibold">{detail.athlete.headline}</p>
                <p className="text-vanta-smoke text-sm mt-2">
                  Baseline to latest: {detail.summary.deltaFromBaseline >= 0 ? "+" : ""}
                  {detail.summary.deltaFromBaseline} points. Recurring issue: {detail.recurringFault ?? "No clear recurring issue"}.
                </p>
                <p className="text-vanta-smoke text-xs mt-2">
                  {detail.athlete.email ?? "No athlete email on file"} · Status <span className="text-vanta-white">{statusBadge.label}</span>
                </p>
              </div>
              {detail.summary.latestRep && (
                <ScoreChip score={detail.summary.latestRep.score} size="lg" showBand />
              )}
            </div>
          </Card>

          <MetricGrid>
            <MetricCell label="Recent analyses" value={detail.reps.length} />
            <MetricCell label="Pending review count" value={detail.summary.reviewCount} />
            <MetricCell label="Latest movement score" value={latestRep?.score ?? "—"} />
            <MetricCell label="Last upload" value={latestRep ? formatDate(latestRep.rep.createdAt) : "—"} />
            <MetricCell label="Latest top issue" value={latestRep?.rep.topIssue ?? detail.recurringFault ?? "—"} />
            <MetricCell label="Latest coaching priority" value={latestCoachingPriority} />
            <MetricCell label="Velocity summary" value={velocitySummary} />
          </MetricGrid>

          <Card flush>
            <div className="p-4">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="label">Trend line</p>
                  <p className="text-vanta-smoke text-xs mt-1">
                    {getMovementLabel(detail.athlete.primaryMovementId)} progression
                  </p>
                </div>
                <Badge variant="info">{detail.movementTrend.length} scored reps</Badge>
              </div>
              <ScoreTrend data={detail.movementTrend.map((item) => ({ label: item.label, score: item.score }))} />
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Recent reps and scores</p>
              <div className="flex flex-col gap-3">
                {detail.reps.length === 0 && (
                  <EmptyState title="No analyses yet." description="Uploads will appear here once this athlete submits a rep." compact />
                )}
                {detail.reps.map((rep) => (
                  <div key={rep.rep.repId} className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.6fr_0.8fr_1fr_auto] gap-3 border-b border-vanta-steel/40 pb-3 last:border-0 last:pb-0">
                    <div>
                      <p className="text-vanta-white text-sm font-medium">
                        {getMovementLabel(rep.rep.movementId)}
                      </p>
                      <p className="text-vanta-smoke text-xs">{formatDateTime(rep.rep.createdAt)}</p>
                    </div>
                    <div className="flex items-center">
                      <ScoreChip score={rep.score} size="sm" />
                    </div>
                    <Badge variant={getReviewBadgeVariant(rep.status)}>
                      {getReviewBadgeLabel(rep.status)}
                    </Badge>
                    <div>
                      <p className="text-vanta-ash text-sm">{rep.fault?.name ?? "No major fault"}</p>
                      <p className="text-vanta-smoke text-xs mt-1">
                        {rep.cue?.athleteCue ?? "Repeat the clean rep"}
                      </p>
                    </div>
                    <Link href={`/coach/review/${rep.rep.repId}`}>
                      <span className="text-signal-blue text-xs font-mono uppercase tracking-widest">
                        Review →
                      </span>
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card flush accent="blue">
            <div className="p-4">
              <div className="flex items-center justify-between mb-4">
                <p className="label">Active mission</p>
                <Target className="w-4 h-4 text-signal-blue" />
              </div>
              {activeMission ? (
                <>
                  <p className="text-vanta-white text-lg font-semibold">{activeMission.title}</p>
                  <p className="text-vanta-smoke text-sm mt-1">{activeMission.description}</p>
                  <MetricRow label="Target score" value={`${activeMission.targetScore}+`} />
                  <MetricRow label="Completion" value={`${activeMission.completionRate}%`} />
                  <div className="flex gap-2 mt-4">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateMission(detail.athlete.id, {
                          targetScore: activeMission.targetScore - 3,
                        })
                      }
                    >
                      -3
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateMission(detail.athlete.id, {
                          targetScore: activeMission.targetScore + 3,
                        })
                      }
                    >
                      +3
                    </Button>
                    <select
                      value={activeMission.status}
                      onChange={(event) =>
                        updateMission(detail.athlete.id, {
                          status: event.target.value as "assigned" | "in_progress" | "completed",
                        })
                      }
                      className={cn("flex-1 min-w-0", formControlNativeSelectClasses())}
                    >
                      <option value="assigned">Assigned</option>
                      <option value="in_progress">In progress</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                </>
              ) : (
                <EmptyState
                  title="No mission assigned."
                  description="Create a fresh mission from the latest rep."
                  compact
                />
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Coach notes and history</p>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What is working, what still leaks, and what cue keeps landing?"
                className={formControlTextareaClasses()}
              />
              <Button
                variant="coach"
                size="sm"
                className="mt-3"
                onClick={() => saveAthleteNote(detail.athlete.id, note)}
              >
                Save note
              </Button>
              <div className="mt-4 flex flex-col gap-2 max-h-48 overflow-y-auto pr-1">
                {athleteComments.length === 0 ? (
                  <p className="text-vanta-smoke text-xs">No coach comments saved yet.</p>
                ) : (
                  athleteComments.map((comment) => (
                    <div key={comment.id} className="border border-vanta-steel/60 rounded-sm px-3 py-2">
                      <p className="text-vanta-ash text-sm">{comment.body}</p>
                      <p className="text-vanta-smoke text-xs mt-1">{formatDateTime(comment.createdAt)}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Just Lift insights (read-only)</p>
              {detail.challengeInsights.length === 0 ? (
                <EmptyState
                  title="No Just Lift attempts yet."
                  description="Athlete attempts appear here after they score and save Just Lift runs."
                  compact
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {detail.challengeInsights.map((insight) => (
                    <div
                      key={insight.challengeSlug}
                      className="border border-vanta-steel/60 rounded-sm px-3 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-vanta-white text-sm font-medium">{insight.challengeName}</p>
                        <Badge variant="info">{insight.latestSource}</Badge>
                      </div>
                      <p className="text-vanta-smoke text-xs mt-1">
                        Latest {formatDateTime(insight.latestAt)} · confidence{" "}
                        {Math.round(insight.latestConfidence * 100)}%
                      </p>
                      <div className="grid grid-cols-2 gap-2 mt-3">
                        <MetricCell label="Best rhythm" value={insight.bestRhythmScore ?? "—"} />
                        <MetricCell label="Latest rhythm" value={insight.latestRhythmScore ?? "—"} />
                        <MetricCell
                          label="Latest movement"
                          value={insight.latestMovementScore ?? "—"}
                        />
                        <MetricCell label="Attempts" value={insight.attemptCount} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Latest clips</p>
              <div className="flex flex-col gap-3">
                {detail.latestClips.map((clip) => (
                  <Link key={clip.rep.repId} href={`/coach/review/${clip.rep.repId}`}>
                    <div className="border border-vanta-steel rounded-sm overflow-hidden hover:border-signal-blue/40 transition-colors">
                      <VideoThumb rep={clip.rep} />
                      <div className="px-3 py-2 flex items-center justify-between">
                        <span className="text-vanta-smoke text-xs">{formatDate(clip.rep.createdAt)}</span>
                        <ScoreChip score={clip.score} size="xs" />
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function CoachReviewQueueScreen() {
  const { ready, state, reviewQueue } = useCoachWorkspace();

  if (!ready || !state) {
    return <LoadingScreen title={BRAND.nav.coach.queue} />;
  }

  const reviewedCount = Object.values(state.reviews).filter(
    (review) => review.status === "overridden"
  ).length;
  const averageConfidence = average(reviewQueue.map((item) => item.rep.result.confidenceScore));
  const pendingByAthlete = reviewQueue.reduce<Record<string, number>>((acc, item) => {
    acc[item.rep.athleteId] = (acc[item.rep.athleteId] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="coach-page-shell">
      <CoachTopBar
        title={COPY.coach.reviewQueueLabel}
        subtitle="Reps that need a coach sign-off before the athlete sees the final read"
        crumbs={[
          { label: BRAND.nav.coach.dashboard, href: "/coach" },
          { label: BRAND.nav.coach.queue },
        ]}
      />

      <MetricGrid className="mb-8">
        <MetricCell label="Queue" value={reviewQueue.length} />
        <MetricCell label="Athletes blocked" value={new Set(reviewQueue.map((item) => item.rep.athleteId)).size} />
        <MetricCell label="Avg app confidence" value={averageConfidence || "—"} />
        <MetricCell label="Overrides saved" value={reviewedCount} />
      </MetricGrid>

      {reviewQueue.length === 0 ? (
        <EmptyState
          title={COPY.coach.noReviewItems}
          description="All low-confidence reps have a coach decision."
        />
      ) : (
        <div className="flex flex-col gap-4">
          {reviewQueue.map((item) => (
            <Link key={item.rep.repId} href={`/coach/review/${item.rep.repId}`}>
              <Card flush interactive accent="amber">
                <div className="p-4 grid grid-cols-1 lg:grid-cols-[1fr_0.8fr_0.8fr_1fr_auto] gap-4 items-center">
                  <div>
                    <p className="text-vanta-white text-sm font-medium">
                      {state.athletes.find((athlete) => athlete.id === item.rep.athleteId)?.name}
                    </p>
                    <p className="text-vanta-smoke text-xs">{formatDateTime(item.rep.createdAt)}</p>
                  </div>
                  <div>
                    <p className="text-vanta-ash text-sm">{getMovementLabel(item.rep.movementId)}</p>
                    <p className="text-vanta-smoke text-xs">{item.rep.source === "live-upload" ? "Live upload" : "Demo upload"}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <ScoreChip score={item.rep.result.totalScore} size="sm" />
                    <ConfidenceBadge confidence={item.rep.result.confidenceRating.level} />
                    <Badge
                      variant="warning"
                      title="Priority combines confidence, age, and athlete queue pressure."
                    >
                      P{getReviewPriorityScore({
                        confidenceScore: item.rep.result.confidenceScore,
                        createdAt: item.rep.createdAt,
                        pendingForAthlete: pendingByAthlete[item.rep.athleteId] ?? 1,
                      })}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-vanta-ash text-sm">{item.fault?.name ?? "No fault tagged"}</p>
                    <p className="text-vanta-smoke text-xs mt-1">
                      {item.cue?.athleteCue ?? "Coach needs to set a cue"}
                    </p>
                  </div>
                  <span className="text-signal-blue text-xs font-mono uppercase tracking-widest">
                    Review →
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function CoachReviewRepScreen({ repId }: { repId: string }) {
  const { ready, state, approveReview, overrideReview, updateMission } = useCoachWorkspace();
  const rep = state?.reps.find((item) => item.repId === repId) ?? null;
  const athlete = rep ? state?.athletes.find((item) => item.id === rep.athleteId) ?? null : null;
  const effective = rep && state ? getEffectiveRepView(state, rep) : null;
  const activeMission = athlete
    ? state?.missions.find((mission) => mission.athleteId === athlete.id && mission.status !== "completed") ?? null
    : null;

  const faultOptions = rep ? getFaultOptions(rep.movementId) : [];
  const defaultFaultId = faultOptions[0]?.id ?? "";
  const [score, setScore] = useState(0);
  const [faultId, setFaultId] = useState("");
  const [cueId, setCueId] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [publishAction, setPublishAction] = useState<"approve" | "override" | null>(null);
  const [comments, setComments] = useState<CoachCommentDto[]>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);
  const [commentSaving, setCommentSaving] = useState(false);

  const reviewComplete = effective ? effective.status !== "pending" : false;

  // Video signed URL — loaded once on mount when a videoPath is present
  const [videoUrl, setVideoUrl] = useState<string | null | "loading">("loading");

  useEffect(() => {
    if (!rep?.videoPath) {
      setVideoUrl(null);
      return;
    }
    let cancelled = false;
    getRepVideoUrlAction(repId).then((url) => {
      if (!cancelled) setVideoUrl(url);
    }).catch(() => {
      if (!cancelled) setVideoUrl(null);
    });
    return () => { cancelled = true; };
  }, [repId, rep?.videoPath]);

  useEffect(() => {
    setScore(effective?.score ?? 0);
    setFaultId(effective?.fault?.faultId ?? defaultFaultId);
    setCueId(effective?.cue?.cueId ?? "");
    setNote(effective?.review?.note ?? "");
  }, [defaultFaultId, repId, effective?.score, effective?.fault?.faultId, effective?.cue?.cueId, effective?.review?.note]);

  const cueOptions = useMemo(() => {
    return rep && faultId ? getCuesForFault(rep.movementId, faultId) : [];
  }, [faultId, rep]);

  useEffect(() => {
    if (cueOptions.length === 0) {
      return;
    }
    if (!cueOptions.some((cue) => cue.id === cueId)) {
      setCueId(cueOptions[0].id);
    }
  }, [cueId, cueOptions]);

  useEffect(() => {
    if (!rep || !athlete) {
      return;
    }
    let cancelled = false;
    listRepCoachCommentsAction(rep.repId, athlete.id)
      .then((loaded) => {
        if (!cancelled) {
          setComments(loaded);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setComments([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [athlete, rep]);

  if (!ready || !state) {
    return <LoadingScreen title="Rep review" />;
  }

  if (!rep || !athlete || !effective) {
    return (
      <div className="coach-page-shell">
        <EmptyState
          title="Rep not available."
          description="Open this rep from Review queue — it may have been removed or reassigned."
          action={{ label: "Back to queue", href: "/coach/review" }}
        />
      </div>
    );
  }

  const reportData = buildCoachReportData({
    athleteName: athlete.name,
    athleteEmail: athlete.email ?? null,
    coachName: state.coachName,
    rep,
    effectiveScore: effective.score,
    effectiveFaultName: effective.fault?.name ?? null,
    effectiveCue: effective.cue?.athleteCue ?? null,
    confidenceScore: rep.result.confidenceScore,
    coachComments: comments,
  });

  return (
    <div className="coach-page-shell">
      <CoachTopBar
        title="Rep review"
        subtitle={`${getMovementLabel(rep.movementId)} · ${formatDateTime(rep.createdAt)}`}
        crumbs={[
          { label: BRAND.nav.coach.dashboard, href: "/coach" },
          { label: BRAND.nav.coach.queue, href: "/coach/review" },
        ]}
        actions={
          <Link
            href="/coach/review"
            className={linkButtonClasses({ variant: "ghost", size: "sm" })}
          >
            Back
          </Link>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 flex flex-col gap-5">
          <Card flush>
            <div className="p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="label">Rep video</p>
                <div className="flex items-center gap-2">
                  <Badge variant={rep.source === "live-upload" ? "info" : "demo"}>
                    {rep.source === "live-upload"
                      ? "Athlete capture"
                      : "Demo upload"}
                  </Badge>
                  <Badge variant={getReviewBadgeVariant(effective.status)}>
                    {getReviewBadgeLabel(effective.status)}
                  </Badge>
                </div>
              </div>
              {videoUrl === "loading" ? (
                <div
                  className="aspect-video bg-vanta-black border border-vanta-steel rounded-sm flex items-center justify-center"
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                  aria-label="Loading video"
                >
                  <div
                    className="h-6 w-6 rounded-full border-2 border-vanta-ash border-t-transparent animate-spin"
                    aria-hidden="true"
                  />
                </div>
              ) : videoUrl ? (
                <video
                  src={videoUrl}
                  controls
                  playsInline
                  className="w-full rounded-sm border border-vanta-steel bg-vanta-black"
                  style={{ aspectRatio: "16/9" }}
                  title={`Rep video: ${rep.clipLabel}`}
                >
                  Your browser does not support video playback.
                </video>
              ) : (
                <div className="aspect-video bg-vanta-black border border-vanta-steel rounded-sm flex flex-col items-center justify-center gap-3">
                  <div className="w-12 h-12 rounded-full border border-vanta-steel flex items-center justify-center">
                    <Play className="w-5 h-5 text-vanta-ash" />
                  </div>
                  <p className="text-vanta-white text-sm font-medium">{rep.clipLabel}</p>
                  <p className="text-vanta-smoke text-xs">
                    {formatDateTime(rep.createdAt)} · angle {rep.cameraAngle.replace("_", " ")}
                  </p>
                  <p className="text-vanta-smoke text-xs">
                    No video file uploaded for this rep.
                  </p>
                </div>
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <p className="label mb-2">App read</p>
                  <ConfidenceBadge confidence={rep.result.confidenceRating.level} />
                  <p className="text-vanta-smoke text-xs mt-2">
                    Confidence score {rep.result.confidenceScore}
                  </p>
                </div>
                <ScoreChip score={rep.result.totalScore} size="lg" showBand />
              </div>
              <MetricRow label="Detected fault" value={rep.result.primaryFault?.name ?? "No primary fault"} accent />
              <MetricRow label="Selected cue" value={rep.result.primaryCue?.athleteCue ?? "Coach should set one"} />
              <MetricRow label="Next action" value={rep.result.nextAction} />
              <MetricRow label="Exercise type" value={rep.exerciseType ?? "Not set"} />
              {formatLoadLabel(rep.loadInput ?? null) && (
                <MetricRow label="Load" value={formatLoadLabel(rep.loadInput ?? null) ?? "—"} />
              )}
              <MetricRow label="Analysis source" value={rep.analysisSource ?? "heuristic"} />
              <MetricRow
                label="Top issue"
                value={rep.topIssue ?? rep.result.primaryFault?.name ?? "No major issue"}
              />
              <MetricRow
                label="Velocity avg"
                value={
                  rep.velocityMetrics?.avgConcentricMps != null
                    ? `${rep.velocityMetrics.avgConcentricMps.toFixed(2)} m/s`
                    : "Unavailable"
                }
                sublabel={
                  rep.velocityMetrics
                    ? `Source ${getVelocitySourceLabel(rep.velocityMetrics.source)} • Confidence ${Math.round(rep.velocityMetrics.confidence * 100)}%`
                    : "Velocity tracking unavailable for this rep."
                }
              />
              <MetricRow
                label="Velocity interpretation"
                value={getVelocityInterpretation(rep.velocityMetrics ?? null)}
                sublabel={
                  getLoadVelocityContext(rep.loadInput ?? { value: null, unit: null, isBodyweight: false, notes: null }, rep.velocityMetrics ?? null) ??
                  getVelocityUnavailableReason(rep.velocityMetrics ?? null)
                }
              />
              {rep.coachingNote && (
                <>
                  <MetricRow label="Coaching summary" value={rep.coachingNote.summary} />
                  <MetricRow
                    label="Correction drill"
                    value={
                      rep.coachingNote.coachingCues.find((cue) => cue.startsWith("Correction drill:")) ??
                      "Use controlled technical reps."
                    }
                  />
                  <MetricRow label="Next session focus" value={rep.coachingNote.nextSessionFocus} />
                </>
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Detected faults</p>
              {rep.result.detectedFaults.length > 0 ? (
                rep.result.detectedFaults.map((fault) => (
                  <MetricRow
                    key={fault.faultId}
                    label={fault.name}
                    value={fault.confidenceScore}
                    sublabel={fault.observation}
                  />
                ))
              ) : (
                <EmptyState title="No faults tagged." compact />
              )}
            </div>
          </Card>
        </div>

        <div className="lg:col-span-2 flex flex-col gap-5">
          <Card flush accent="blue">
            <div className="p-4">
              <div className="flex items-center justify-between mb-4">
                <p className="label">{COPY.coach.overrideLabel}</p>
                <Badge variant="coach">Coach only</Badge>
              </div>
              <MetricRow
                label="Current status"
                value={getReviewBadgeLabel(effective.status)}
                sublabel="Publish makes this result visible in athlete app."
              />
              <MetricRow
                label="Published to athlete"
                value={reviewComplete ? "Yes" : "No"}
                sublabel={reviewComplete ? "Already published." : "Will publish on approve or override."}
              />
              <MetricRow
                label="Athlete-visible preview"
                value={effective.cue?.athleteCue ?? "Coach cue not selected"}
                sublabel={`Score ${effective.score} · ${effective.fault?.name ?? "No major fault"}`}
              />

              {submitError && (
                <div
                  className="mb-4 border border-signal-red/30 bg-signal-red/10 rounded-sm px-3 py-2"
                  role="alert"
                  aria-live="assertive"
                >
                  <p className="text-signal-red text-xs">{submitError}</p>
                </div>
              )}

              {message && (
                <div
                  className="mb-4 border border-signal-green/30 bg-signal-green/10 rounded-sm px-3 py-2"
                  role="status"
                  aria-live="polite"
                >
                  <p className="text-signal-green text-xs">{message}</p>
                </div>
              )}

              {reviewComplete && effective?.review && (
                <div className="mb-4 rounded-sm border border-edge/75 bg-depth/40 px-3 py-2">
                  <p className="text-fg-subtle text-xs">
                    Review on file · saved {formatDateTime(effective.review.reviewedAt)}
                    {effective.review.status === "approved"
                      ? " · approved as scored"
                      : " · coach override applied"}
                  </p>
                </div>
              )}

              <div className="flex flex-col gap-4">
                <div>
                  <label htmlFor="coach-review-score" className="label">
                    Coach score
                  </label>
                  <input
                    id="coach-review-score"
                    type="number"
                    min={0}
                    max={100}
                    value={score}
                    disabled={reviewComplete || isPending}
                    onChange={(event) => setScore(Number(event.target.value))}
                    className={cn(
                      "mt-1 w-full",
                      formControlInputCompactClasses("font-mono tabular-nums")
                    )}
                  />
                </div>

                <div>
                  <label htmlFor="coach-review-fault" className="label">
                    Coach fault
                  </label>
                  <select
                    id="coach-review-fault"
                    value={faultId}
                    disabled={reviewComplete || isPending}
                    onChange={(event) => setFaultId(event.target.value)}
                    className={cn("mt-1 w-full", formControlNativeSelectClasses())}
                  >
                    {faultOptions.map((fault) => (
                      <option key={fault.id} value={fault.id}>
                        {fault.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="coach-review-cue" className="label">
                    Coach cue
                  </label>
                  <select
                    id="coach-review-cue"
                    value={cueId}
                    disabled={reviewComplete || isPending}
                    onChange={(event) => setCueId(event.target.value)}
                    className={cn("mt-1 w-full", formControlNativeSelectClasses())}
                  >
                    {cueOptions.map((cue) => (
                      <option key={cue.id} value={cue.id}>
                        {cue.athleteCue}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="coach-review-note" className="label">
                    Coach note
                  </label>
                  <textarea
                    id="coach-review-note"
                    rows={4}
                    value={note}
                    disabled={reviewComplete || isPending}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Why this read stays, what changed, and what the athlete should feel next."
                    className={cn("mt-1 w-full", formControlTextareaClasses())}
                  />
                </div>

                <Button
                  type="button"
                  variant="primary"
                  fullWidth
                  disabled={reviewComplete || isPending}
                  aria-busy={isPending}
                  onClick={() => {
                    setSubmitError(null);
                    setMessage("");
                    setPublishAction("approve");
                    startTransition(() => {
                      void (async () => {
                        try {
                          await approveReview(rep.repId, note);
                          setMessage("Approved as-is and published to the athlete.");
                        } catch (e) {
                          setMessage("");
                          setSubmitError(
                            e instanceof Error ? e.message : "Could not save review."
                          );
                        } finally {
                          setPublishAction(null);
                        }
                      })();
                    });
                  }}
                >
                  {isPending && publishAction === "approve" ? "Publishing…" : "Approve and publish"}
                </Button>

                <Button
                  type="button"
                  variant="coach"
                  fullWidth
                  disabled={reviewComplete || isPending}
                  aria-busy={isPending}
                  onClick={() => {
                    setSubmitError(null);
                    setMessage("");
                    setPublishAction("override");
                    startTransition(() => {
                      void (async () => {
                        try {
                          await overrideReview(rep.repId, {
                            correctedScore: score,
                            correctedFaultId: faultId || undefined,
                            correctedCueId: cueId || undefined,
                            note,
                          });
                          setMessage("Override saved and published.");
                        } catch (e) {
                          setMessage("");
                          setSubmitError(
                            e instanceof Error ? e.message : "Could not save review."
                          );
                        } finally {
                          setPublishAction(null);
                        }
                      })();
                    });
                  }}
                >
                  {isPending && publishAction === "override" ? "Publishing…" : "Save override and publish"}
                </Button>
              </div>
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Coach-approved output</p>
              <MetricRow label="Score" value={effective.score} />
              <MetricRow label="Fault" value={effective.fault?.name ?? "No major fault"} />
              <MetricRow label="Cue" value={effective.cue?.athleteCue ?? "No cue selected"} />
              <MetricRow label="Exercise" value={rep.exerciseType ?? "Not set"} />
              {formatLoadLabel(rep.loadInput ?? null) && (
                <MetricRow label="Load" value={formatLoadLabel(rep.loadInput ?? null) ?? "—"} />
              )}
              <MetricRow label="Analysis source" value={rep.analysisSource ?? "heuristic"} />
              <MetricRow
                label="Velocity peak"
                value={
                  rep.velocityMetrics?.peakConcentricMps != null
                    ? `${rep.velocityMetrics.peakConcentricMps.toFixed(2)} m/s`
                    : "Unavailable"
                }
                sublabel={
                  rep.velocityMetrics?.warning ??
                  getVelocityUnavailableReason(rep.velocityMetrics ?? null)
                }
              />
              {effective.review?.note && (
                <MetricRow label="Note" value={effective.review.note} />
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Coach comments</p>
              <div className="flex flex-col gap-3 mb-4 max-h-44 overflow-y-auto pr-1">
                {comments.length === 0 ? (
                  <p className="text-vanta-smoke text-xs">
                    No comments yet. Add context for follow-up coaching.
                  </p>
                ) : (
                  comments.map((comment) => (
                    <div key={comment.id} className="border border-vanta-steel/60 rounded-sm px-3 py-2">
                      <p className="text-vanta-white text-sm">{comment.body}</p>
                      <p className="text-vanta-smoke text-[10px] mt-1">
                        {formatDateTime(comment.createdAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
              {commentError && (
                <p className="text-signal-red text-xs mb-2" role="alert">
                  {commentError}
                </p>
              )}
              <textarea
                rows={3}
                value={commentDraft}
                onChange={(event) => {
                  setCommentDraft(event.target.value);
                  if (commentError) {
                    setCommentError(null);
                  }
                }}
                placeholder="Add coach-only context for this rep."
                className={cn("mt-1 w-full", formControlTextareaCompactClasses())}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3"
                disabled={commentSaving}
                onClick={() => {
                  const body = commentDraft.trim();
                  if (!body) {
                    setCommentError("Enter a comment before saving.");
                    return;
                  }
                  setCommentSaving(true);
                  setCommentError(null);
                  void createRepCoachCommentAction({
                    repCaptureId: rep.repId,
                    athleteId: athlete.id,
                    body,
                  })
                    .then((result) => {
                      if (!result.ok) {
                        setCommentError(result.error);
                        return;
                      }
                      setComments((prev) => [...prev, result.comment]);
                      setCommentDraft("");
                    })
                    .catch(() => {
                      setCommentError("Unable to save comment.");
                    })
                    .finally(() => {
                      setCommentSaving(false);
                    });
                }}
              >
                {commentSaving ? "Saving…" : "Add comment"}
              </Button>
              {!commentSaving && !commentError && (
                <p className="text-vanta-smoke text-[10px] mt-2">Comment save state is independent from publish state.</p>
              )}
            </div>
          </Card>

          <CoachReportPreview data={reportData} />

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Mission in play</p>
              {activeMission ? (
                <>
                  <p className="text-vanta-white text-sm font-medium">{activeMission.title}</p>
                  <p className="text-vanta-smoke text-xs mt-1">{activeMission.description}</p>
                  <div className="flex gap-2 mt-4">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateMission(athlete.id, {
                          targetScore: activeMission.targetScore - 2,
                        })
                      }
                    >
                      -2
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateMission(athlete.id, {
                          targetScore: activeMission.targetScore + 2,
                        })
                      }
                    >
                      +2
                    </Button>
                    <span className="ml-auto text-vanta-white font-mono text-sm">
                      {activeMission.targetScore}+
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-start gap-2 text-vanta-smoke text-xs">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>No mission is assigned yet for this athlete.</span>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function CoachInsightsScreen() {
  const { ready, insights, dashboard } = useCoachWorkspace();

  if (!ready || !insights || !dashboard) {
    return <LoadingScreen title={BRAND.nav.coach.trends} />;
  }

  return (
    <div className="coach-page-shell">
      <CoachTopBar
        title="Team trends"
        subtitle="Average scores, fault patterns, and mission completion across your roster"
        crumbs={[
          { label: BRAND.nav.coach.dashboard, href: "/coach" },
          { label: BRAND.nav.coach.trends },
        ]}
      />

      <MetricGrid className="mb-8">
        <MetricCell label="Avg team score" value={insights.teamAverage} />
        <MetricCell label="Mission completion" value={`${insights.missionCompletionRate}%`} />
        <MetricCell label="Pending review" value={dashboard.pendingReviewCount} />
        <MetricCell label="Top fault" value={insights.faultPatterns[0]?.name ?? "—"} />
      </MetricGrid>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card flush>
          <div className="p-4">
            <p className="label mb-4">Average score by athlete and movement</p>
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-2">
                <thead>
                  <tr>
                    <th className="text-left text-vanta-smoke text-[10px] font-mono uppercase tracking-widest">
                      Athlete
                    </th>
                    {insights.completionByMovement.map((movement) => (
                      <th
                        key={movement.movementId}
                        className="text-left text-vanta-smoke text-[10px] font-mono uppercase tracking-widest"
                      >
                        {movement.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {insights.athleteMovementAverages.map((row) => (
                    <tr key={row.athlete.id}>
                      <td className="text-vanta-white text-sm pr-3 whitespace-nowrap">
                        {row.athlete.name}
                      </td>
                      {insights.completionByMovement.map((movement) => (
                        <td key={movement.movementId}>
                          <div
                            className={`px-2 py-2 rounded-sm border text-xs font-mono ${getScoreTone(
                              row.values[movement.movementId]
                            )}`}
                          >
                            {row.values[movement.movementId] ?? "—"}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-4">Common team fault patterns</p>
            <div className="flex flex-col gap-4">
              {insights.faultPatterns.map((fault) => (
                <div key={fault.name}>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-vanta-white text-sm">{fault.name}</p>
                    <span className="text-vanta-smoke text-xs font-mono">{fault.share}%</span>
                  </div>
                  <div className="h-2 bg-vanta-steel rounded-full overflow-hidden">
                    <div
                      className="h-full bg-signal-red rounded-full"
                      style={{ width: `${fault.share}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-4">Mission completion rate</p>
            <div className="flex flex-col gap-4">
              {insights.completionByMovement.map((movement) => (
                <div key={movement.movementId}>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-vanta-ash text-sm">{movement.name}</p>
                    <span className="text-vanta-white text-sm font-mono">{movement.rate}%</span>
                  </div>
                  <div className="h-2 bg-vanta-steel rounded-full overflow-hidden">
                    <div
                      className="h-full bg-signal-blue rounded-full"
                      style={{ width: `${movement.rate}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-4">What this tells the coach</p>
            <div className="flex flex-col gap-3 text-sm text-vanta-ash">
              <div className="flex items-start gap-2">
                <TrendingUp className="w-4 h-4 mt-0.5 text-signal-blue shrink-0" />
                <span>The heatmap makes athlete-by-athlete score spread obvious without another heavy chart.</span>
              </div>
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 text-signal-amber shrink-0" />
                <span>The fault stack reveals where the team keeps leaking the same movement pattern.</span>
              </div>
              <div className="flex items-start gap-2">
                <Target className="w-4 h-4 mt-0.5 text-signal-blue shrink-0" />
                <span>Mission completion rate shows whether correction is turning into repeatable behavior.</span>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
