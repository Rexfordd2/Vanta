"use client";

import { Button } from "@/components/ui/button";
import type { LiveCoachSummary } from "@/lib/capture/live-coach-summary";

/**
 * Set summary from the experimental live coach. It sits beside the grade and
 * never replaces it: the official result still comes from the recorded clip.
 */
export function LiveCoachSummaryCard({
  summary,
  onDismiss,
}: {
  summary: LiveCoachSummary;
  onDismiss: () => void;
}) {
  return (
    <section
      className="rounded-sm border border-edge bg-depth p-4 text-sm"
      aria-labelledby="live-coach-summary-title"
      data-testid="live-coach-summary"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="live-coach-summary-title" className="text-base font-semibold">
            Live feedback from your set
          </h2>
          <p className="text-xs text-fg-muted">
            Experimental. Your grade still comes from the recorded clip.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onDismiss} data-testid="live-coach-summary-dismiss">
          Close
        </Button>
      </div>

      {!summary.available ? (
        <p className="mt-3" data-testid="live-coach-summary-unavailable">
          {summary.unavailableMessage}
        </p>
      ) : (
        <>
          <ul className="mt-3 space-y-1" data-testid="live-coach-summary-counts">
            <li>Reps read: {summary.repsScored}</li>
            <li>Reps not scored: {summary.repsUnscored}</li>
            <li>
              Clear tracking: {summary.tracking.goodPercent}% of the set
              {summary.tracking.interruptions > 0
                ? `, camera stopped ${summary.tracking.interruptions} time${summary.tracking.interruptions === 1 ? "" : "s"}`
                : ""}
            </li>
          </ul>

          {summary.cues.length > 0 ? (
            <div className="mt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Cues shown</h3>
              <ul className="mt-1 space-y-1" data-testid="live-coach-summary-cues">
                {summary.cues.map((cue) => (
                  <li key={cue.cueId}>
                    <span className="font-semibold">{cue.text}</span> ({cue.faultName}), shown {cue.shown}
                    {cue.shown === 1 ? " time" : " times"}
                    {cue.resolved ? ", then not seen on later reps" : ""}
                    {cue.suppressedAfterRepeats ? ", then held back to avoid repeating" : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-3" data-testid="live-coach-summary-no-cues">
              No cues were shown during this set.
            </p>
          )}

          {summary.repeatedObservations.length > 0 ? (
            <div className="mt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Seen on more than one rep</h3>
              <ul className="mt-1 space-y-1" data-testid="live-coach-summary-repeated">
                {summary.repeatedObservations.map((item) => (
                  <li key={item.faultId}>
                    {item.faultName}: {item.reps} reps
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {summary.uncertainNotes.length > 0 ? (
            <ul className="mt-3 space-y-1 text-xs text-fg-muted" data-testid="live-coach-summary-uncertain">
              {summary.uncertainNotes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}

          {summary.guidance.length > 0 ? (
            <div className="mt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">What these mean</h3>
              <ul className="mt-1 space-y-2" data-testid="live-coach-summary-guidance">
                {summary.guidance.map((item) => (
                  <li key={item.faultId}>
                    <p className="font-semibold">{item.faultName}</p>
                    {item.explanation ? <p>{item.explanation}</p> : null}
                    {item.cue ? <p className="text-fg-muted">{item.cue}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
