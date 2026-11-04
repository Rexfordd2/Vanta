/**
 * Supabase SSR helpers for Next.js.
 *
 * Uses @supabase/ssr to create cookie-aware clients that work correctly
 * in middleware, server components, and route handlers.
 *
 * - createSupabaseMiddlewareClient  → use in src/middleware.ts
 * - createSupabaseServerComponentClient → use in Server Components / Route Handlers
 *
 * Neither function is safe to call in Client Components. Use
 * getSupabaseBrowserClient() from ./client.ts there instead.
 */

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { assertPublishableSupabaseKey } from "@/lib/identity/clerk-supabase-client";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";
import type { Database } from "./database.types";

/**
 * Creates a Supabase client for use in Next.js middleware.
 *
 * The client reads the session from the incoming request cookies and writes
 * any refreshed tokens back to the response. Both the request and the
 * mutable response must be passed in so cookies can round-trip.
 *
 * @param request  The incoming NextRequest.
 * @param response A mutable NextResponse (usually NextResponse.next()).
 */
export function createSupabaseMiddlewareClient(
  request: NextRequest,
  response: NextResponse
) {
  return createServerClient<Database>(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });
}

/**
 * Creates a Supabase client for use in Server Components and Route Handlers.
 *
 * Reads cookies via next/headers — only valid in server-side Next.js code.
 * Automatically refreshes the session when the access token is expiring.
 */
export async function createSupabaseServerComponentClient() {
  const clerkConfigured = Boolean(
    process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  );
  if (process.env.VITEST !== "true" && clerkConfigured) {
    const { auth } = await import("@clerk/nextjs/server");
    const session = await auth();
    const publishableKey = getSupabaseAnonKey();
    assertPublishableSupabaseKey(publishableKey);
    return createClient<Database>(getSupabaseUrl(), publishableKey, {
      accessToken: async () => (session.userId ? session.getToken() : null),
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  const cookieStore = await cookies();

  return createServerClient<Database>(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // setAll is called from a Server Component context where cookies
          // cannot be mutated. This is safe to ignore — the session will be
          // refreshed on the next middleware pass.
        }
      },
    },
  });
}
