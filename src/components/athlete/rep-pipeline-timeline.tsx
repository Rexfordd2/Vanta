"use client";

import { cn } from "@/lib/utils";
import type { AnalysisStatus } from "@/lib/supabase/database.types";

/** Client-side grade upload flow (before navigation to /app/processing). */
export type GradeUploadPhaseUi =
  | "idle"
  | "validating"
  | "uploading"
  | "uploaded"
  | "processing"
  | "grading"
  | "graded"
  | "failed";

const GRADE_STEPS: Array<{ id: GradeUploadPhaseUi; label: string; caption: string }> = [
  { id: "idle", label: "Ready", caption: "Choose a clip to grade." },
  { id: "validating", label: "Checking clip", caption: "Validating format and size." },
  { id: "uploading", label: "Uploading", caption: "Sending your video securely." },
  { id: "uploaded", label: "Saved", caption: "Video stored on your account." },
  { id: "processing", label: "Preparing", caption: "Optional pose sample & handoff." },
  { id: "grading", label: "Starting analysis", caption: "Queuing scoring on the server." },
  { id: "graded", label: "Done", caption: "Opening the analysis screen." },
];

function gradeStepIndex(phase: GradeUploadPhaseUi): number {
  if (phase === "failed") return -1;
  const order: GradeUploadPhaseUi[] = [
    "idle",
    "validating",
    "uploading",
    "uploaded",
    "processing",
    "grading",
    "graded",
  ];
  const idx = order.indexOf(phase);
  return idx < 0 ? 0 : idx;
}

export function GradeUploadTimeline({
  phase,
  uploadPercent,
  failedMessage,
}: {
  phase: GradeUploadPhaseUi;
  uploadPercent?: number;
  failedMessage?: string | null;
}) {
  const activeIdx = gradeStepIndex(phase);

  return (
    <div
      className="rounded-sm border border-edge/60 bg-depth/40 p-4 shadow-vanta-inset"
      aria-label="Upload progress"
    >
      <ol className="space-y-3">
        {GRADE_STEPS.map((step, i) => {
          const failed = phase === "failed";
          const isCurrent = !failed && i === activeIdx;
          const isDone = !failed && i < activeIdx;

          return (
            <li key={step.id} className="flex gap-3">
              <span
                className={cn(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-mono",
                  isDone && "border-signal-green/60 bg-signal-green/10 text-signal-green",
                  isCurrent && "border-signal-red bg-signal-red/15 text-fg",
                  !isDone && !isCurrent && "border-edge bg-depth text-fg-subtle"
                )}
                aria-hidden
              >
                {isDone ? "✓" : i + 1}
              </span>
              <div className="min-w-0 pt-0.5">
                <p
                  className={cn(
                    "text-xs font-semibold uppercase tracking-[0.08em]",
                    isCurrent ? "text-fg" : "text-fg-subtle"
                  )}
                >
                  {step.label}
                  {step.id === "uploading" && phase === "uploading" && uploadPercent != null
                    ? ` · ${uploadPercent}%`
                    : null}
                </p>
                <p className="text-caption text-fg-muted">{step.caption}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {phase === "failed" && failedMessage ? (
        <p className="mt-3 text-sm text-signal-amber" role="alert">
          {failedMessage}
        </p>
      ) : null}
    </div>
  );
}

const SERVER_STEPS: Array<{
  match: (s: AnalysisStatus) => boolean;
  label: string;
  caption: string;
}> = [
  { match: (s) => s === "uploaded" || s === "queued", label: "Received", caption: "Clip is in the queue." },
  {
    match: (s) => s === "processing",
    label: "Processing video",
    caption: "Reading motion from your clip.",
  },
  { match: (s) => s === "processed", label: "Processed", caption: "Preparing your grade." },
  { match: (s) => s === "grading", label: "Grading", caption: "Scoring form and cues." },
  {
    match: (s) =>
      s === "graded" || s === "completed" || s === "published" || s === "needs_review",
    label: "Finished",
    caption: "Results are ready.",
  },
];

function serverActiveIndex(status: AnalysisStatus): number {
  if (status === "failed" || status === "grading_failed") return -1;
  const idx = SERVER_STEPS.findIndex((step) => step.match(status));
  return idx < 0 ? 0 : idx;
}

export function RepAnalysisTimeline({
  analysisStatus,
  failed,
}: {
  analysisStatus: AnalysisStatus;
  failed?: boolean;
}) {
  const activeIdx = failed ? -1 : serverActiveIndex(analysisStatus);

  return (
    <div className="rounded-sm border border-edge/60 bg-depth/40 p-4 w-full max-w-sm">
      <p className="label mb-3">Status</p>
      <ol className="space-y-2.5">
        {SERVER_STEPS.map((step, i) => {
          const isCurrent = !failed && i === activeIdx;
          const isDone = !failed && i < activeIdx;

          return (
            <li key={step.label} className="flex gap-3">
              <span
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[9px] font-mono",
                  isDone && "border-signal-green/60 bg-signal-green/10 text-signal-green",
                  isCurrent && "border-signal-red bg-signal-red/15 text-vanta-white",
                  !isDone && !isCurrent && "border-vanta-steel/80 text-vanta-smoke"
                )}
                aria-hidden
              >
                {isDone ? "✓" : i + 1}
              </span>
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-xs font-medium",
                    isCurrent ? "text-vanta-white" : "text-vanta-smoke"
                  )}
                >
                  {step.label}
                </p>
                <p className="text-vanta-smoke/90 text-[11px] leading-snug">{step.caption}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
