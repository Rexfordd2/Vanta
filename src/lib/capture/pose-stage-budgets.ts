/**
 * Explicit bounded time budgets for client pose stages.
 * One global timer must never cover init + extraction + upload + analysis.
 */

/** MediaPipe WASM + model createFromOptions budget (ms). */
export const POSE_INIT_TIMEOUT_MS = 40_000;

/** Video metadata / decode readiness budget (ms). */
export const POSE_VIDEO_READY_TIMEOUT_MS = 12_000;

/** Seek+draw+inference sample loop budget after warm init (ms). */
export const POSE_EXTRACTION_LOOP_TIMEOUT_MS = 35_000;

/** Sidecar serialize + storage upload budget (ms). */
export const POSE_SIDECAR_UPLOAD_TIMEOUT_MS = 30_000;

/** Analysis trigger / request budget (ms) — separate from extraction. */
export const POSE_ANALYSIS_REQUEST_TIMEOUT_MS = 60_000;

/** Hard maximum samples across initial + refinement passes. */
export const POSE_HARD_MAX_SAMPLES = 28;

/**
 * Rep Analysis only (opt-in through denseSampleHz): an evenly spaced pass so
 * each phase of every rep can be timed. The production grading path never
 * uses these and keeps POSE_HARD_MAX_SAMPLES.
 */
export const REP_ANALYSIS_SAMPLE_HZ = 12;
export const REP_ANALYSIS_MAX_SAMPLES = 240;
export const REP_ANALYSIS_LOOP_TIMEOUT_MS = 90_000;

/** Initial adaptive pass size (bounded). */
export const POSE_INITIAL_SAMPLE_COUNT = 16;

/** Optional refinement samples when inference works but evidence is thin. */
export const POSE_REFINEMENT_SAMPLE_COUNT = 8;

/** Soft cap on serialized sidecar JSON bytes (safety; Storage allows more). */
export const POSE_SIDECAR_MAX_BYTES = 4_500_000;

/**
 * Bounded stage timer. Clears on settle; AbortSignal cancels without leaving
 * a live timer that can abort a later stage.
 */
export function withStageTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  signal?: AbortSignal
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Pose stage aborted.", "AbortError"));
      return;
    }
    let settled = false;
    const id = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(label));
    }, ms);
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException("Pose stage aborted.", "AbortError"));
    };
    const cleanup = () => {
      clearTimeout(id);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}
