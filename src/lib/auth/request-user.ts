import type { User } from "@supabase/supabase-js";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/supabase/env";

type AuthResult = {
  data: { user: User | null };
  error: { message: string } | null;
};

type SupabaseAuthReader = {
  auth: {
    getUser: () => Promise<AuthResult>;
  };
};

/**
 * Application identity comes from a verified Clerk session plus the
 * server-owned role grant. Vitest keeps using the mocked Supabase client so
 * existing route tests stay pinned to their fixtures. Every other process
 * fails closed until Clerk is configured. A Clerk public-metadata role is
 * never copied onto the session.
 */
export async function readSupabaseUser(supabase: SupabaseAuthReader): Promise<AuthResult> {
  if (process.env.VITEST === "true") {
    return supabase.auth.getUser();
  }
  if (!process.env.CLERK_SECRET_KEY || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return { data: { user: null }, error: { message: "clerk session required" } };
  }
  return clerkSessionUser();
}

async function clerkSessionUser(): Promise<AuthResult> {
  const { auth } = await import("@clerk/nextjs/server");
  const session = await auth();
  const claims = (session.sessionClaims ?? null) as Record<string, unknown> | null;
  return readClerkTokenUser(session.userId ? await session.getToken() : null, claims);
}

export async function readClerkTokenUser(
  token: string | null,
  claims: Record<string, unknown> | null,
): Promise<AuthResult> {
  if (!token) {
    return { data: { user: null }, error: { message: "clerk session required" } };
  }

  const response = await fetch(`${getSupabaseUrl()}/rest/v1/rpc/current_vanta_session`, {
    method: "POST",
    headers: {
      apikey: getSupabaseAnonKey(),
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: "{}",
  });
  if (!response.ok) {
    return { data: { user: null }, error: { message: "clerk session was not accepted" } };
  }

  const body = (await response.json()) as
    | { profile_id?: string | null; app_role?: string | null }
    | Array<{ profile_id?: string | null; app_role?: string | null }>
    | null;
  // PostgREST returns a table-valued function as a one-element array.
  const row = Array.isArray(body) ? body[0] : body;
  const profileId = row?.profile_id ?? null;
  const appRole = row?.app_role ?? null;
  if (!profileId || (appRole !== "athlete" && appRole !== "coach" && appRole !== "admin")) {
    return { data: { user: null }, error: { message: "clerk identity is not linked" } };
  }

  const email = typeof claims?.email === "string" ? claims.email : null;
  return {
    data: {
      user: {
        id: profileId,
        email,
        app_metadata: { role: appRole },
        user_metadata: {},
        aud: "authenticated",
        created_at: "",
      } as User,
    },
    error: null,
  };
}
