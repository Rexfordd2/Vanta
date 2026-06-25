/**
 * Opt-in capture diagnostics — development or NEXT_PUBLIC_CAPTURE_DEBUG=1 only.
 */

const ENABLED =
  typeof process !== "undefined" &&
  (process.env.NODE_ENV === "development" ||
    process.env.NEXT_PUBLIC_CAPTURE_DEBUG === "1");

export function captureDebug(event: string, detail?: Record<string, unknown>): void {
  if (!ENABLED) return;
  if (detail) {
    console.info(`[capture] ${event}`, detail);
  } else {
    console.info(`[capture] ${event}`);
  }
}

export function captureDebugError(
  event: string,
  error: unknown,
  detail?: Record<string, unknown>
): void {
  if (!ENABLED) return;
  console.warn(`[capture] ${event}`, { error, ...detail });
}
