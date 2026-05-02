export type CoachRosterStatus =
  | "invited"
  | "active"
  | "pending_review"
  | "inactive";

export type CoachRosterRow = {
  athleteId: string | null;
  name: string | null;
  email: string | null;
  status: CoachRosterStatus;
  lastUploadAt: string | null;
  latestMovementScore: number | null;
  latestTopIssue: string | null;
  pendingReviewCount: number;
};

export type DeriveRosterStatusInput = {
  athleteId: string | null;
  name?: string | null;
  email?: string | null;
  inviteStatus?: "invited" | "accepted" | null;
  relationshipStatus?: "connected" | "inactive" | null;
  lastUploadAt?: string | null;
  pendingReviewCount?: number | null;
  latestAnalysisScore?: number | null;
  latestMovementScore?: number | null;
  latestTopIssue?: string | null;
  lastActiveAt?: string | null;
};

const INACTIVE_WINDOW_DAYS = 21;

function isWithinActiveWindow(timestamp: string | null | undefined): boolean {
  if (!timestamp) {
    return false;
  }
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  const daysSince = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  return daysSince <= INACTIVE_WINDOW_DAYS;
}

export function deriveCoachRosterRow(input: DeriveRosterStatusInput): CoachRosterRow {
  const pendingReviewCount = Math.max(0, Math.trunc(input.pendingReviewCount ?? 0));
  const latestMovementScore =
    input.latestMovementScore ?? input.latestAnalysisScore ?? null;

  const lastActivity = input.lastActiveAt ?? input.lastUploadAt ?? null;

  let status: CoachRosterStatus;
  if (!input.athleteId || input.inviteStatus === "invited") {
    status = "invited";
  } else if (pendingReviewCount > 0) {
    status = "pending_review";
  } else if (input.relationshipStatus === "inactive") {
    status = "inactive";
  } else if (isWithinActiveWindow(lastActivity)) {
    status = "active";
  } else {
    status = "inactive";
  }

  return {
    athleteId: input.athleteId,
    name: input.name ?? null,
    email: input.email ?? null,
    status,
    lastUploadAt: input.lastUploadAt ?? null,
    latestMovementScore:
      typeof latestMovementScore === "number" && Number.isFinite(latestMovementScore)
        ? Math.round(latestMovementScore)
        : null,
    latestTopIssue: input.latestTopIssue ?? null,
    pendingReviewCount,
  };
}
