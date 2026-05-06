"use client";

import { useCoachWorkspace } from "@/components/coach/coach-workspace-provider";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { Button } from "@/components/ui/button";

/**
 * Warns coaches when workspace load failed client-side — distinct from an empty roster.
 */
export function CoachWorkspaceSyncBanner() {
  const { coachWorkspaceSyncError, reloadCoachWorkspace, coachWorkspaceReloading } =
    useCoachWorkspace();

  if (!coachWorkspaceSyncError) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-content px-4 pb-4 pt-6 sm:px-8 sm:pt-10 lg:px-12 lg:pt-11">
      <FeedbackBanner tone="warning" role="alert" aria-live="assertive" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 font-medium">{coachWorkspaceSyncError}</p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="shrink-0"
          disabled={coachWorkspaceReloading}
          aria-busy={coachWorkspaceReloading}
          onClick={() => reloadCoachWorkspace()}
        >
          {coachWorkspaceReloading ? "Retrying…" : "Retry sync"}
        </Button>
      </FeedbackBanner>
    </div>
  );
}
