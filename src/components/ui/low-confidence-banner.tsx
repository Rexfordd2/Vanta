import { cn } from "@/lib/utils";

interface LowConfidenceBannerProps {
  reason?: string;
  /** Whether the rep is awaiting coach review (vs. already reviewed) */
  awaitingReview?: boolean;
  /** Override the default header label */
  title?: string;
  /** Compact version for list rows */
  compact?: boolean;
  className?: string;
}

/**
 * Shown when `rep_analyses.confidence_summary` is missing or incomplete.
 * Never silently treat reconstructor defaults as real confidence data.
 */
export function ConfidenceIncompleteBanner({
  awaitingCoachReview,
  className,
}: {
  awaitingCoachReview: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-sm border border-signal-blue/30 bg-signal-blue/5 p-4",
        className
      )}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 h-2 w-2 rounded-full bg-signal-blue flex-shrink-0" />
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-signal-blue mb-1">
            Confidence details unavailable
          </p>
          <p className="text-sm leading-relaxed text-vanta-ash">
            {awaitingCoachReview
              ? "We couldn’t load saved confidence data for this rep. It still needs coach review before the read is fully confirmed—check back after your coach finishes, or contact support if this keeps happening."
              : "We couldn’t load saved confidence data for this analysis. The score and cues below may still help, but take them as guidance only. Try another capture with a clearer angle, or contact support if you see this often."}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * LowConfidenceBanner — shown when a rep analysis has low confidence.
 *
 * Handles two states:
 * 1. Awaiting coach review — score/cue are withheld from athlete
 * 2. Already reviewed — coach has approved or overridden the result
 *
 * Design principle: never show a false score. Be honest with the athlete
 * that the rep is being reviewed without making it feel like a failure.
 */
export function LowConfidenceBanner({
  reason,
  awaitingReview = true,
  title,
  compact = false,
  className,
}: LowConfidenceBannerProps) {
  if (compact) {
    return (
      <div
        className={cn(
          "flex items-center gap-2 rounded-sm border border-signal-amber/30 bg-signal-amber/5 px-3 py-1.5",
          className
        )}
        role="status"
        aria-label="Low confidence rep"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-signal-amber flex-shrink-0" />
        <p className="font-mono text-xs uppercase tracking-widest text-signal-amber">
          {awaitingReview ? "Needs review" : "Reviewed"}
        </p>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rounded-sm border border-signal-amber/30 bg-signal-amber/5 p-4",
        className
      )}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 h-2 w-2 rounded-full bg-signal-amber flex-shrink-0" />
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-signal-amber mb-1">
            {title ?? (awaitingReview ? "Coach review required" : "Reviewed by coach")}
          </p>
          <p className="text-sm leading-relaxed text-vanta-ash">
            {reason ?? (awaitingReview
              ? "This rep was captured with lower confidence than usual. Your coach will review it before you see the final score and cue."
              : "Your coach has reviewed this rep. The score and cue below reflect their assessment.")}
          </p>
        </div>
      </div>
    </div>
  );
}

interface LowConfidenceQueueItemProps {
  athleteName: string;
  movement: string;
  confidenceScore: number;
  reason?: string;
  onApprove?: () => void;
  onOverride?: () => void;
  className?: string;
}

/**
 * LowConfidenceQueueItem — a single item in the coach review queue.
 * Shows why the rep needs review and exposes approve/override actions.
 */
export function LowConfidenceQueueItem({
  athleteName,
  movement,
  confidenceScore,
  reason,
  onApprove,
  onOverride,
  className,
}: LowConfidenceQueueItemProps) {
  return (
    <div
      className={cn(
        "flex items-start gap-4 rounded-sm border border-vanta-steel/60 p-4",
        "hover:border-signal-amber/30 transition-colors",
        className
      )}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <p className="text-sm font-medium text-vanta-white truncate">
            {athleteName}
          </p>
          <span className="font-mono text-xs uppercase tracking-widest text-signal-amber border border-signal-amber/30 px-1.5 py-0.5 rounded-sm flex-shrink-0">
            {confidenceScore}% conf.
          </span>
        </div>
        <p className="font-mono text-xs text-vanta-smoke mb-1.5">{movement}</p>
        {reason && (
          <p className="text-xs text-vanta-ash leading-relaxed">{reason}</p>
        )}
      </div>
      <div className="flex flex-col gap-2 flex-shrink-0">
        {onApprove && (
          <button
            onClick={onApprove}
            className="rounded-sm border border-signal-green/30 bg-signal-green/5 px-3 py-1.5 font-mono text-xs uppercase tracking-widest text-signal-green hover:bg-signal-green/10 transition-colors"
          >
            Approve
          </button>
        )}
        {onOverride && (
          <button
            onClick={onOverride}
            className="rounded-sm border border-signal-blue/30 bg-signal-blue/5 px-3 py-1.5 font-mono text-xs uppercase tracking-widest text-signal-blue hover:bg-signal-blue/10 transition-colors"
          >
            Override
          </button>
        )}
      </div>
    </div>
  );
}

interface LowConfidenceQueueEmptyProps {
  className?: string;
}

/**
 * LowConfidenceQueueEmpty — shown when the review queue is clear.
 */
export function LowConfidenceQueueEmpty({
  className,
}: LowConfidenceQueueEmptyProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-sm border border-dashed border-vanta-steel py-10 text-center",
        className
      )}
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full border border-signal-green/30 bg-signal-green/5">
        <span className="font-mono text-sm text-signal-green">✓</span>
      </span>
      <p className="text-sm font-medium text-vanta-ash">Queue is clear</p>
      <p className="text-xs text-vanta-smoke max-w-xs">
        All reps have been reviewed. New uploads will appear here if they need
        coach attention.
      </p>
    </div>
  );
}
