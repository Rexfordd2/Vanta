import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/supabase/env-server";
import { allowedClerkIssuer } from "@/lib/identity/clerk-issuer";
import { clerkProvisionPayload, verifiedProfileWrite } from "@/lib/identity/clerk-profile-provision";
import { verifiedClerkPrimaryEmail } from "@/lib/identity/clerk-verified-email";
import { VANTA_PRODUCTION_SUPABASE_PROJECT_REF } from "@/lib/identity/nonproduction-environment-guard.mjs";
import { parseSafeReturnPath } from "@/lib/trust/safe-redirect";

/**
 * Creates a fresh Vanta profile for the verified Clerk session.
 * The client cannot choose the subject, profile id, role, or team.
 */
export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session.userId) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const issuer = issuerFromClaims(session.sessionClaims);
  if (!issuer) {
    return NextResponse.json({ ok: false, error: "clerk issuer missing" }, { status: 403 });
  }

  const client = await clerkClient();
  const clerkUser = await client.users.getUser(session.userId);
  const email = verifiedClerkPrimaryEmail(clerkUser);
  if (!email) {
    return provisionFailure(request, "verified-email-required");
  }
  const fullName =
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ").trim() ||
    claimString(session.sessionClaims, "name") ||
    "Vanta athlete";
  const payload = clerkProvisionPayload({
    issuer,
    clerkSub: session.userId,
    email,
    fullName,
  });
  const serviceKey = getSupabaseServiceRoleKey();
  const response = await fetch(`${getSupabaseUrl()}/rest/v1/rpc/provision_clerk_profile`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    return provisionFailure(request, "profile-provision-failed");
  }

  const profileId = await response.json();
  if (typeof profileId !== "string") {
    return provisionFailure(request, "profile-provision-failed");
  }
  const readback = await fetch(
    `${getSupabaseUrl()}/rest/v1/profiles?id=eq.${profileId}&select=email`,
    {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  );
  const rows = readback.ok ? await readback.json() : null;
  const stored = Array.isArray(rows) ? rows[0]?.email : null;
  if (!verifiedProfileWrite({ profileId, storedEmail: stored, expectedEmail: email }).ok) {
    return provisionFailure(request, "profile-provision-failed");
  }

  const next = parseSafeReturnPath(request.nextUrl.searchParams.get("next")) ?? "/app";
  return NextResponse.redirect(new URL(next, request.url));
}

function provisionFailure(request: NextRequest, error: "verified-email-required" | "profile-provision-failed") {
  const url = new URL("/login", request.url);
  url.searchParams.set("error", error);
  return NextResponse.redirect(url);
}

function issuerFromClaims(claims: Record<string, unknown> | null | undefined): string | null {
  return allowedClerkIssuer({
    claimsIssuer: typeof claims?.iss === "string" ? claims.iss : null,
    configuredDomain: process.env.CLERK_ISSUER_DOMAIN,
    vercelEnv: process.env.VERCEL_ENV,
    nodeEnv: process.env.NODE_ENV,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    productionProjectRef: VANTA_PRODUCTION_SUPABASE_PROJECT_REF,
  });
}

function claimString(
  claims: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  const value = claims?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
