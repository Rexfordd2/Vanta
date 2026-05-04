"use client";

import { useEffect, useRef, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ScoreChip } from "@/components/ui/score-chip";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import {
  ACCEPTED_VIDEO_MIME_TYPES,
  MAX_VIDEO_SIZE_LABEL,
  validateVideoUploadFile,
  resolveVideoMimeType,
} from "@/lib/uploads/upload-validation";
import {
  classifyUploadFailure,
  getUploadFailureMessage,
  type UploadFailureReason,
} from "@/lib/uploads/upload-errors";
import { normalizeExerciseType, type ExerciseTypeId } from "@/lib/analysis/exercises";
import {
  requestLiveCaptureSession,
  getLiveCaptureErrorMessage,
  type LiveCaptureSession,
  type LiveCaptureErrorCode,
} from "@/lib/capture/media-recorder";
import {
  createRepCaptureAction,
  analyzeRepAction,
  startSessionAction,
  loadAthleteStateAction,
  listAthleteHistoryAction,
  type AthleteHistoryItem,
} from "@/app/app/actions";
import { uploadRepVideoWithProgress } from "@/lib/supabase/upload-client";
import {
  loadDemoAthleteState,
  saveDemoAthleteState,
  submitDemoRep,
} from "@/lib/demo-athlete-session";

// ─── Constants ────────────────────────────────────────────────────────────────

const CAMERA_OPTIONS: Array<{ id: AnalysisCameraAngle; label: string }> = [
  { id: "side", label: "Side" },
  { id: "rear_45", label: "Rear 45°" },
  { id: "front", label: "Front" },
];

const GRADE_METRICS = [
  "Form",
  "Control",
  "Rhythm",
  "Velocity",
  "Consistency",
] as const;

// ─── Types ────────────────────────────────────────────────────────────────────

type UploadPhase =
  | { phase: "idle" }
  | { phase: "uploading"; percent: number }
  | { phase: "grading" }
  | { phase: "error"; reason: UploadFailureReason }
  | { phase: "capture_error"; code: LiveCaptureErrorCode };

type CapturePhase =
  | { phase: "idle" }
  | { phase: "requesting" }
  | { phase: "ready"; session: LiveCaptureSession }
  | { phase: "recording"; session: LiveCaptureSession }
  | { phase: "stopped" };

// ─── Helpers ─────────────────────────────────────────────────────────────────

function resolveMovement(id: string | null | undefined): (typeof ACTIVE_MOVEMENTS)[0] {
  return ACTIVE_MOVEMENTS.find((m) => m.id === id) ?? ACTIVE_MOVEMENTS[0]!;
}

// ─── Recent results list ──────────────────────────────────────────────────────

function RecentResults({ refreshKey }: { refreshKey: number }) {
  const [items, setItems] = useState<AthleteHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (FLAGS.demoMode) return;
    let cancelled = false;
    setLoading(true);
    listAthleteHistoryAction(6)
      .then((rows) => { if (!cancelled) setItems(rows); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refreshKey]);

  if (FLAGS.demoMode) {
    const state = loadDemoAthleteState();
    const reps = [...(state?.reps ?? [])].reverse().slice(0, 6);
    if (reps.length === 0) {
      return (
        <EmptyState
          title="No graded clips yet."
          description="Upload or record a clip to see your results here."
          compact
        />
      );
    }
    return (
      <div className="flex flex-col gap-2">
        {reps.map((rep) => (
          <Link
            key={rep.repId}
            href={`/app/result/${rep.repId}` as Route}
            className="border border-vanta-steel rounded-sm bg-vanta-obsidian px-4 py-3 flex items-center justify-between"
          >
            <div>
              <p className="text-vanta-white text-sm font-medium">
                {ACTIVE_MOVEMENTS.find((m) => m.id === rep.movementId)?.name ?? rep.movementId}
              </p>
              <p className="text-vanta-smoke text-xs">
                {new Date(rep.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <ScoreChip score={rep.result.totalScore} size="sm" />
            </div>
          </Link>
        ))}
      </div>
    );
  }

  if (loading) {
    return <p className="text-vanta-smoke text-sm">Loading…</p>;
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title="No graded clips yet."
        description="Upload or record a clip to see your results here."
        compact
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {items.slice(0, 6).map((item) => (
        <Link
          key={item.repId}
          href={`/app/result/${item.repId}` as Route}
          className="border border-vanta-steel rounded-sm bg-vanta-obsidian px-4 py-3 flex items-center justify-between"
        >
          <div>
            <p className="text-vanta-white text-sm font-medium">
              {ACTIVE_MOVEMENTS.find((m) => m.id === item.movementId)?.name ?? item.movementId}
            </p>
            <p className="text-vanta-smoke text-xs">
              {new Date(item.capturedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ScoreChip score={item.movementScore} size="sm" />
          </div>
        </Link>
      ))}
    </div>
  );
}

// ─── Live Capture panel ───────────────────────────────────────────────────────

function LiveCapturePanel({
  onFile,
  busy,
}: {
  onFile: (file: File) => void;
  busy: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [capture, setCapture] = useState<CapturePhase>({ phase: "idle" });
  const [captureError, setCaptureError] = useState<string | null>(null);

  // Attach stream to video element for preview
  useEffect(() => {
    if (
      (capture.phase === "ready" || capture.phase === "recording") &&
      videoRef.current
    ) {
      videoRef.current.srcObject = capture.session.stream;
    }
  }, [capture]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (capture.phase === "ready" || capture.phase === "recording") {
        capture.session.release();
      }
    };
    // only run on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleStart() {
    setCaptureError(null);
    setCapture({ phase: "requesting" });
    try {
      const session = await requestLiveCaptureSession();
      setCapture({ phase: "ready", session });
    } catch (err) {
      const code = (err as { code?: LiveCaptureErrorCode }).code ?? "camera_unavailable";
      setCaptureError(getLiveCaptureErrorMessage(code as LiveCaptureErrorCode));
      setCapture({ phase: "idle" });
    }
  }

  function handleRecord() {
    if (capture.phase !== "ready") return;
    const session = capture.session;
    session.start();
    setCapture({ phase: "recording", session });
  }

  async function handleStop() {
    if (capture.phase !== "recording") return;
    const session = capture.session;
    setCapture({ phase: "stopped" });
    try {
      const file = await session.stop();
      onFile(file);
    } catch (err) {
      const code = (err as { code?: LiveCaptureErrorCode }).code ?? "record_failed";
      setCaptureError(getLiveCaptureErrorMessage(code as LiveCaptureErrorCode));
      setCapture({ phase: "idle" });
    }
  }

  function handleCancel() {
    if (capture.phase === "ready" || capture.phase === "recording") {
      capture.session.release();
    }
    setCapture({ phase: "idle" });
    setCaptureError(null);
  }

  return (
    <div className="flex flex-col gap-3">
      {captureError && (
        <div className="border border-signal-red/40 bg-signal-red/10 rounded-sm px-4 py-3" role="alert">
          <p className="text-signal-red text-sm font-semibold">{captureError}</p>
        </div>
      )}

      {(capture.phase === "ready" || capture.phase === "recording") && (
        <div className="rounded-sm overflow-hidden bg-vanta-steel aspect-video w-full">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover"
          />
        </div>
      )}

      {capture.phase === "idle" && (
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          disabled={busy}
          onClick={handleStart}
        >
          Open Camera
        </Button>
      )}

      {capture.phase === "requesting" && (
        <Button variant="secondary" size="lg" fullWidth disabled>
          Requesting camera…
        </Button>
      )}

      {capture.phase === "ready" && (
        <div className="flex gap-2">
          <Button variant="primary" size="lg" fullWidth onClick={handleRecord}>
            Start Recording
          </Button>
          <Button variant="ghost" size="lg" onClick={handleCancel}>
            Cancel
          </Button>
        </div>
      )}

      {capture.phase === "recording" && (
        <div className="flex gap-2">
          <Button variant="primary" size="lg" fullWidth onClick={handleStop}>
            <span className="inline-block w-2 h-2 rounded-full bg-signal-red animate-pulse mr-2" />
            Stop &amp; Grade
          </Button>
          <Button variant="ghost" size="lg" onClick={handleCancel}>
            Cancel
          </Button>
        </div>
      )}

      {capture.phase === "stopped" && (
        <Button variant="secondary" size="lg" fullWidth disabled>
          Submitting…
        </Button>
      )}
    </div>
  );
}

// ─── Main GradeClipScreen ─────────────────────────────────────────────────────

export function GradeClipScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const movementParam = searchParams.get("movement");
  const [movementId, setMovementId] = useState<MovementId>(
    (resolveMovement(movementParam).id) as MovementId
  );
  const [cameraAngle, setCameraAngle] = useState<AnalysisCameraAngle>("side");
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>({ phase: "idle" });
  const [resultRefreshKey, setResultRefreshKey] = useState(0);

  const busy = uploadPhase.phase === "uploading" || uploadPhase.phase === "grading";

  // ── Session + rep pipeline ─────────────────────────────────────────────────

  async function ensureSession(mId: MovementId): Promise<string> {
    const state = FLAGS.demoMode ? loadDemoAthleteState() : await loadAthleteStateAction();
    const openSession = state?.sessions.find(
      (s) => s.movementId === mId && s.finishedAt === null
    );
    if (openSession) return openSession.sessionId;
    return startSessionAction(mId);
  }

  async function runUploadPipeline(file: File) {
    setUploadPhase({ phase: "uploading", percent: 0 });

    const resolved = resolveVideoMimeType(file) ?? (file.type || "video/mp4");

    try {
      const sessionId = await ensureSession(movementId);
      const exerciseType: ExerciseTypeId = normalizeExerciseType(undefined, movementId);

      const { repCaptureId, athleteId } = await createRepCaptureAction({
        sessionId,
        movementId,
        source: "record",
        cameraAngle,
        exerciseType,
      });

      const { bucket, path } = await uploadRepVideoWithProgress(
        { athleteId, sessionId, repCaptureId, file, resolvedMime: resolved },
        (percent) => setUploadPhase({ phase: "uploading", percent })
      );

      setUploadPhase({ phase: "grading" });

      const result = await analyzeRepAction({
        repCaptureId,
        sessionId,
        movementId,
        source: "record",
        cameraAngle,
        videoPath: path,
        storageBucket: bucket,
        exerciseType,
      });

      track("clip_upload", { movementId, source: "record", cameraAngle, sessionId });
      track("analysis_completed", {
        repId: result.repCaptureId,
        movementId,
        score: result.totalScore,
        confidenceLevel: result.confidenceLevel,
        requiresReview: result.requiresReview,
        provider: "production",
      });

      setResultRefreshKey((k) => k + 1);
      setUploadPhase({ phase: "idle" });
      router.push(`/app/processing/${result.repCaptureId}` as Route);
    } catch (err) {
      setUploadPhase({ phase: "error", reason: classifyUploadFailure(err) });
    }
  }

  async function handleFileSelected(file: File) {
    const validation = validateVideoUploadFile(file);
    if (!validation.ok) {
      setUploadPhase({
        phase: "error",
        reason: validation.error === "invalid_type"
          ? "invalid_type"
          : validation.error === "too_large"
            ? "too_large"
            : "upload_failed",
      });
      return;
    }

    if (FLAGS.demoMode) {
      // Demo: synthetic result, no real upload
      const state = loadDemoAthleteState();
      if (!state) return;
      const result = submitDemoRep(state, { movementId, source: "upload", cameraAngle });
      saveDemoAthleteState(result.state);
      router.push(`/app/processing/${result.rep.repId}` as Route);
      return;
    }

    await runUploadPipeline(file);
  }

  // ─── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <AthleteHeader title="Grade a Clip" back={{ href: "/app" as Route }} />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">

        {/* ── Headline ───────────────────────────────────────────────────────── */}
        <Card flush>
          <div className="p-4">
            <p className="text-vanta-white text-lg font-semibold">Grade a Clip</p>
            <p className="text-vanta-smoke text-sm mt-1">
              Upload or record a short set. Vanta grades form, control, rhythm, and velocity where
              available.
            </p>
            <p className="text-vanta-smoke text-xs mt-2 italic">
              Beta score — useful for practice, not final measurement.
            </p>
          </div>
        </Card>

        {/* ── Movement selector ──────────────────────────────────────────────── */}
        <Card flush>
          <div className="p-4">
            <p className="label mb-2">Movement</p>
            <div className="flex flex-wrap gap-2">
              {ACTIVE_MOVEMENTS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={movementId === m.id}
                  onClick={() => setMovementId(m.id as MovementId)}
                  className={cn(
                    "px-3 py-2 rounded-sm border text-xs font-mono uppercase tracking-widest transition-colors",
                    movementId === m.id
                      ? "border-signal-red bg-signal-red/10 text-vanta-white"
                      : "border-vanta-steel bg-vanta-obsidian text-vanta-smoke hover:text-vanta-ash"
                  )}
                >
                  {m.name}
                </button>
              ))}
            </div>
            <p className="label mt-3 mb-2">Camera angle</p>
            <div className="flex gap-2">
              {CAMERA_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={cameraAngle === opt.id}
                  onClick={() => setCameraAngle(opt.id)}
                  className={cn(
                    "px-3 py-2 rounded-sm border text-xs font-mono uppercase tracking-widest transition-colors",
                    cameraAngle === opt.id
                      ? "border-signal-red bg-signal-red/10 text-vanta-white"
                      : "border-vanta-steel bg-vanta-obsidian text-vanta-smoke hover:text-vanta-ash"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </Card>

        {/* ── Error state ────────────────────────────────────────────────────── */}
        {uploadPhase.phase === "error" && (
          <div
            className="border border-signal-red/40 bg-signal-red/10 rounded-sm px-4 py-3"
            role="alert"
          >
            <p className="text-signal-red text-sm font-semibold">
              {getUploadFailureMessage(uploadPhase.reason)}
            </p>
            <button
              type="button"
              className="text-vanta-smoke text-xs mt-2 underline"
              onClick={() => setUploadPhase({ phase: "idle" })}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ── Progress ───────────────────────────────────────────────────────── */}
        {(uploadPhase.phase === "uploading" || uploadPhase.phase === "grading") && (
          <Card flush>
            <div className="p-4">
              <div className="flex items-center justify-between mb-2">
                <p className="text-vanta-white text-sm font-medium">
                  {uploadPhase.phase === "grading"
                    ? "Grading…"
                    : `Uploading ${uploadPhase.percent}%`}
                </p>
              </div>
              <div className="h-1.5 bg-vanta-steel rounded-full overflow-hidden">
                <div
                  className={cn(
                    "h-full transition-all duration-300",
                    uploadPhase.phase === "grading"
                      ? "bg-signal-blue animate-pulse w-full"
                      : "bg-signal-red"
                  )}
                  style={
                    uploadPhase.phase === "uploading"
                      ? { width: `${uploadPhase.percent}%` }
                      : undefined
                  }
                />
              </div>
            </div>
          </Card>
        )}

        {/* ── Section: Upload Clip ───────────────────────────────────────────── */}
        <section>
          <p className="label mb-3">Upload Video</p>
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Choose a video file to upload"
            accept={ACCEPTED_VIDEO_MIME_TYPES.join(",")}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              void handleFileSelected(file);
            }}
          />
          <Button
            variant="primary"
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => {
              setUploadPhase({ phase: "idle" });
              fileInputRef.current?.click();
            }}
          >
            Upload Clip
          </Button>
          <p className="text-vanta-smoke text-xs mt-2 text-center">
            MP4, MOV, or WebM · max {MAX_VIDEO_SIZE_LABEL}
          </p>
        </section>

        {/* ── Section: Live Capture ──────────────────────────────────────────── */}
        <section>
          <p className="label mb-3">Record Live</p>
          <LiveCapturePanel onFile={handleFileSelected} busy={busy} />
        </section>

        {/* ── Section: What Vanta Grades ─────────────────────────────────────── */}
        <Card flush>
          <div className="p-4">
            <p className="label mb-2">What Vanta grades</p>
            <ul className="flex flex-col gap-1">
              {GRADE_METRICS.map((m) => (
                <li key={m} className="text-vanta-smoke text-sm flex items-center gap-2">
                  <span className="w-1 h-1 rounded-full bg-signal-red flex-shrink-0" />
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        {/* ── Section: Recent Results ────────────────────────────────────────── */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <p className="label">Recent Results</p>
            <Link
              href="/app/progress"
              className="text-vanta-smoke text-xs underline"
            >
              See all
            </Link>
          </div>
          <RecentResults refreshKey={resultRefreshKey} />
        </section>

        {/* ── Just Lift bridge ───────────────────────────────────────────────── */}
        {FLAGS.gameMode && (
          <Card accent="blue" flush>
            <div className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-vanta-white text-sm font-semibold">Use results in Just Lift</p>
                <p className="text-vanta-smoke text-xs mt-1">
                  Grade a clip, then beat your last attempt.
                </p>
              </div>
              <Link href="/app/trials">
                <Button variant="secondary" size="sm">
                  Just Lift
                </Button>
              </Link>
            </div>
          </Card>
        )}

      </main>
    </>
  );
}
