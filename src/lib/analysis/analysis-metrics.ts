/**
 * PII-free analysis pipeline metrics.
 *
 * Logs structured events for ops dashboards. Never include athlete names,
 * emails, video paths with user folders beyond opaque ids, or raw landmarks.
 */

export type AnalysisConfidenceBand = "high" | "medium" | "low" | "insufficient";

export type AnalysisMetricEvent =
  | {
      name: "analysis_started";
      props: {
        movementId: string;
        source: "upload" | "record" | "api" | "pipeline";
        hasPoseFrames: boolean;
      };
    }
  | {
      name: "pose_extraction_completed";
      props: {
        frameCount: number;
        durationMs: number;
        sampleCount: number;
      };
    }
  | {
      name: "pose_extraction_failed";
      props: {
        reason: string;
        frameCount: number;
        durationMs: number;
      };
    }
  | {
      name: "analysis_completed";
      props: {
        movementId: string;
        confidenceBand: AnalysisConfidenceBand;
        frameCount: number;
        analysisDurationMs: number;
        publishedToAthlete: boolean;
        adapterId: string;
      };
    }
  | {
      name: "routed_to_manual_review";
      props: {
        movementId: string;
        reason: string;
        confidenceBand: AnalysisConfidenceBand;
        frameCount: number;
      };
    };

function safeConsole(event: AnalysisMetricEvent): void {
  const payload = {
    event: event.name,
    ...event.props,
    ts: new Date().toISOString(),
  };
  console.info(`[analysis-metric] ${event.name}`, payload);
}

/**
 * Emit a pipeline metric. Server-safe (console). Client callers may also
 * mirror selected events through `track()` when the catalogue includes them.
 */
export function emitAnalysisMetric(event: AnalysisMetricEvent): void {
  try {
    safeConsole(event);
  } catch {
    // Never let metrics break analysis.
  }
}

export function confidenceBandFromScore(
  confidenceScore: number,
  opts?: { insufficient?: boolean }
): AnalysisConfidenceBand {
  if (opts?.insufficient) return "insufficient";
  if (confidenceScore >= 80) return "high";
  if (confidenceScore >= 55) return "medium";
  return "low";
}
