import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { createSupabaseMiddlewareClient } from "@/lib/supabase/ssr";
import type { UserRole } from "@/lib/supabase/database.types";
import { demoAuthBypassAllowed } from "@/lib/auth/demo-mode";
import { readClerkTokenUser, readSupabaseUser } from "@/lib/auth/request-user";
import { getSessionRole, sessionHasAdminRole } from "@/lib/auth/session-role";
import {
  buildCanonicalRedirectUrl,
  resolveRequestHost,
  resolveRequestOrigin,
  shouldEnforceCanonicalHost,
} from "@/lib/server/canonical-app-origin";
import {
  parseSafeReturnPath,
  withSafeReturnQuery,
} from "@/lib/trust/safe-redirect";

/**
 * Vanta route guard middleware.
 *
 * Two mutually exclusive paths:
 *
 * DEMO MODE  (NEXT_PUBLIC_DEMO_MODE=true)
 *   All routes pass through without any auth check. Used for product demos
 *   and sales calls. The /demo showcase is also only reachable in this mode.
 *   This path must never call Supabase to avoid leaking empty-key errors.
 *
 * PRODUCTION MODE  (NEXT_PUBLIC_DEMO_MODE=false, the default)
 *   Every protected route is validated against a real Supabase session.
 *   Role is read via getSessionRole from trusted `app_metadata.role` only.
 *   Missing, invalid, or user-editable `user_metadata.role` grants nothing.
 *   No extra DB round-trip is needed inside the middleware hot path.
 *
 * Protected route rules:
 *   /app/*       → authenticated + role === "athlete"
 *   /coach/*     → authenticated + role === "coach"
 *   /internal/*  → authenticated + sessionHasAdminRole (`app_metadata.role === "admin"`)
 *   /demo        → demo mode only; redirects to / in production
 *
 * Unauthenticated users are redirected to /login?next=<intended-path> so the
 * login page can send them to the right place after sign-in.
 *
 * Role-mismatched users (e.g. coach visiting /app) are redirected to their
 * own home rather than login so they are not locked in a redirect loop.
 */
type ClerkMiddlewareSession = {
  userId: string | null;
  getToken: () => Promise<string | null>;
  sessionClaims?: Record<string, unknown> | null;
};

export async function routeGuard(request: NextRequest, clerkSession?: ClerkMiddlewareSession) {
  const { pathname } = request.nextUrl;

  const requestHost = resolveRequestHost(request);
  if (shouldEnforceCanonicalHost(requestHost)) {
    const canonicalTarget = buildCanonicalRedirectUrl(request);
    if (canonicalTarget) {
      return NextResponse.redirect(canonicalTarget, 308);
    }
  }

  if (pathname.startsWith("/supabase-todos")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // ─── Demo mode: fully isolated bypass ───────────────────────────────────
  const isDemoMode = demoAuthBypassAllowed(process.env);

  if (isDemoMode) {
    return NextResponse.next();
  }

  // ─── Production: /demo is not available ─────────────────────────────────
  if (pathname.startsWith("/demo")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next({
    request: { headers: request.headers },
  });

  // getUser() performs a lightweight JWT validation — no DB round-trip.
  // It also silently refreshes an expiring access token and writes the new
  // token back via setAll().
  const supabase = createSupabaseMiddlewareClient(request, response);
  const clerkResult = clerkSession
    ? await readClerkTokenUser(
        clerkSession.userId ? await clerkSession.getToken() : null,
        clerkSession.sessionClaims ?? null,
      )
    : null;
  const user = clerkResult
    ? clerkResult.data.user
    : (await readSupabaseUser(supabase)).data.user;

  const role = getSessionRole(user);
  const clerkLinked = Boolean(clerkSession && user);
  const enrollmentComplete = async () =>
    clerkLinked || isEnrollmentComplete(supabase, user!.id, user!);

  // ─── Auth routes: redirect already-logged-in users to their home ─────────
  // Recovery must keep an authenticated session on /login/reset-password* so
  // the user can set a new password after the email callback/hydrator.
  const isPasswordResetRoute = pathname.startsWith("/login/reset-password");
  const isAuthRoute =
    (pathname.startsWith("/login") && !isPasswordResetRoute) ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forgot-password");

  if (isAuthRoute && user) {
    const origin = resolveRequestOrigin(request);
    const safeNext = parseSafeReturnPath(request.nextUrl.searchParams.get("next"));
    const enrolled = await enrollmentComplete();
    if (!enrolled && (role === "athlete" || role === "coach")) {
      return NextResponse.redirect(new URL(withSafeReturnQuery("/invite", safeNext), origin));
    }
    return NextResponse.redirect(new URL(safeNext ?? roleHome(role), origin));
  }

  // ─── Athlete routes (/app/*) ─────────────────────────────────────────────
  if (pathname.startsWith("/app")) {
    if (!user) {
      return redirectToLogin(request, pathname);
    }
    if (role !== "athlete") {
      return redirectDocumentOrDenyAction(
        request,
        new URL(roleHome(role), resolveRequestOrigin(request)),
        403,
      );
    }
    if (!(await enrollmentComplete())) {
      return redirectDocumentOrDenyAction(
        request,
        new URL(
          withSafeReturnQuery("/invite", `${pathname}${request.nextUrl.search}`),
          resolveRequestOrigin(request),
        ),
        403,
      );
    }
    return response;
  }

  // ─── Coach routes (/coach/*) ─────────────────────────────────────────────
  if (pathname.startsWith("/coach")) {
    if (!user) {
      return redirectToLogin(request, pathname);
    }
    if (role !== "coach") {
      return redirectDocumentOrDenyAction(
        request,
        new URL(roleHome(role), resolveRequestOrigin(request)),
        403,
      );
    }
    if (!(await enrollmentComplete())) {
      return redirectDocumentOrDenyAction(
        request,
        new URL(
          withSafeReturnQuery("/invite", `${pathname}${request.nextUrl.search}`),
          resolveRequestOrigin(request),
        ),
        403,
      );
    }
    return response;
  }

  // ─── Internal routes (/internal/*) — admin only ──────────────────────────
  if (pathname.startsWith("/internal")) {
    if (!user) {
      return redirectToLogin(request, pathname);
    }
    if (!sessionHasAdminRole(user)) {
      return redirectDocumentOrDenyAction(
        request,
        new URL(roleHome(role), resolveRequestOrigin(request)),
        403,
      );
    }
    return response;
  }

  // ─── Everything else is public ───────────────────────────────────────────
  return response;
}

// Tests call routeGuard directly. Next.js calls clerkMiddleware so auth() can
// see the request. Without that wrapper, a configured Clerk key makes every
// matched page throw before the route renders.
const clerkGuard = clerkMiddleware(async (auth, request) => {
  const session = await auth();
  return routeGuard(request, {
    userId: session.userId,
    getToken: () => session.getToken(),
    sessionClaims: (session.sessionClaims ?? null) as Record<string, unknown> | null,
  });
});

export function middleware(
  request: NextRequest,
  event?: NextFetchEvent,
): Promise<NextResponse> {
  const clerkConfigured = Boolean(
    process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  );
  if (process.env.VITEST === "true" || !clerkConfigured) {
    return routeGuard(request);
  }
  return clerkGuard(request, event as NextFetchEvent) as Promise<NextResponse>;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function isServerActionRequest(request: NextRequest): boolean {
  return request.headers.has("next-action");
}

/**
 * Document navigations redirect. Server-action posts must not.
 * A redirect to an HTML page leaves the action promise pending, so the
 * capture screen stays on "Uploading 0%" with no error and no retry.
 */
function denyServerAction(status: 401 | 403): NextResponse {
  return new NextResponse(null, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function redirectToLogin(request: NextRequest, intendedPath: string) {
  if (isServerActionRequest(request)) return denyServerAction(401);
  const origin = resolveRequestOrigin(request);
  const url = new URL("/login", origin);
  const safeNext = parseSafeReturnPath(intendedPath);
  if (safeNext) {
    url.searchParams.set("next", safeNext);
  }
  return NextResponse.redirect(url);
}

function redirectDocumentOrDenyAction(
  request: NextRequest,
  destination: string | URL,
  status: 401 | 403,
) {
  if (isServerActionRequest(request)) return denyServerAction(status);
  const url =
    destination instanceof URL
      ? destination
      : new URL(destination, resolveRequestOrigin(request));
  return NextResponse.redirect(url);
}

/** Returns the appropriate home path for a given role. */
function roleHome(role: UserRole | null): string {
  if (role === "coach") return "/coach";
  if (role === "athlete") return "/app";
  if (role === "admin") return "/internal/dashboard";
  return "/";
}

/**
 * Invited Auth users may carry a JWT role before application enrollment finishes.
 * Prefer the enrollment_complete app_metadata stamp; fall back to a profile row.
 */
async function isEnrollmentComplete(
  supabase: ReturnType<typeof createSupabaseMiddlewareClient>,
  userId: string,
  user: { app_metadata?: Record<string, unknown> | null }
): Promise<boolean> {
  if (user.app_metadata?.enrollment_complete === true) {
    return true;
  }

  const { data } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  return Boolean(data?.id);
}

export const config = {
  matcher: [
    /*
     * Match every path except:
     *   - Next.js internals (_next/*)
     *   - Static files (favicon, images, fonts, MediaPipe WASM/model assets)
     *   - The auth callback route (must be reachable without a session)
     *   - API routes (handled by their own auth guards)
     */
    "/((?!_next/static|_next/image|favicon.ico|mediapipe/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?|wasm|task)$|auth/callback|api/).*)",
  ],
};
