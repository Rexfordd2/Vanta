import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveRequestOrigin } from "@/lib/server/canonical-app-origin";

/**
 * Supabase Auth callbacks are retired. Old recovery and invite links fail closed.
 */
export async function GET(request: NextRequest) {
  const origin = resolveRequestOrigin(request);
  return NextResponse.redirect(new URL("/login?error=password-login-retired", origin));
}
