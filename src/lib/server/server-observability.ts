import type { AppErrorCode } from "@/lib/server/api-result-types";

export type ServerFailureContext = {
  /** HTTP route path e.g. POST /api/analyze */
  route?: string;
  /** Server action or function name */
  function?: string;
  step: string;
  userId?: string | null;
  /** Rep / capture id (video pipeline) */
  videoId?: string | null;
  errorCode: AppErrorCode | string;
  /** Safe summary for logs — no secrets */
  message: string;
  internalCause?: unknown;
};

/**
 * Structured server-side failure log. Stack traces only in non-production.
 */
export function logServerFailure(ctx: ServerFailureContext): void {
  const timestamp = new Date().toISOString();
  let internalCauseMessage: string | undefined;
  let internalStack: string | undefined;

  if (ctx.internalCause instanceof Error) {
    internalCauseMessage = ctx.internalCause.message.slice(0, 1200);
    if (process.env.NODE_ENV !== "production" && ctx.internalCause.stack) {
      internalStack = ctx.internalCause.stack.slice(0, 2500);
    }
  } else if (ctx.internalCause != null) {
    internalCauseMessage = String(ctx.internalCause).slice(0, 500);
  }

  const { internalCause: _omit, ...rest } = ctx;

  console.error(
    JSON.stringify({
      scope: "vanta.server.failure",
      ...rest,
      timestamp,
      ...(internalCauseMessage ? { internalCauseMessage } : {}),
      ...(internalStack ? { internalStack } : {}),
    })
  );
}
