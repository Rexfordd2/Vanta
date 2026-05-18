import { NextResponse } from "next/server";
import type { ApiResult, AppErrorCode, PublicApiError } from "@/lib/server/api-result-types";

export function jsonApiOk<T>(data: T, init?: ResponseInit): NextResponse {
  const body: ApiResult<T> = { success: true, data };
  return NextResponse.json(body, { status: 200, ...init });
}

export function jsonApiFailure(
  error: PublicApiError,
  status: number,
  init?: ResponseInit
): NextResponse {
  const body = { success: false as const, error };
  return NextResponse.json(body, { status, ...init });
}

export function jsonApiError(
  code: AppErrorCode,
  message: string,
  status: number,
  details?: Record<string, unknown>,
  init?: ResponseInit
): NextResponse {
  const error: PublicApiError = {
    code,
    message,
    ...(details && Object.keys(details).length > 0 ? { details } : {}),
  };
  return jsonApiFailure(error, status, init);
}
