import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/supabase/env-server";
import { parseSafeReturnPath } from "@/lib/trust/safe-redirect";

const SHARED_DEVELOPMENT_ISSUER = "https://outgoing-mite-62.clerk.accounts.dev";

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

  const email = verifiedEmail(session.sessionClaims) ?? `clerk-${session.userId}@users.vanta.invalid`;
  const fullName = claimString(session.sessionClaims, "name") ?? "Vanta athlete";
  const response = await fetch(`${getSupabaseUrl()}/rest/v1/rpc/provision_clerk_profile`, {
    method: "POST",
    headers: {
      apikey: getSupabaseServiceRoleKey(),
      Authorization: `Bearer ${getSupabaseServiceRoleKey()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      p_issuer: issuer,
      p_clerk_sub: session.userId,
      p_email: email,
      p_full_name: fullName,
    }),
  });

  if (!response.ok) {
    return NextResponse.json({ ok: false, error: "profile provisioning failed" }, { status: 403 });
  }

  const next = parseSafeReturnPath(request.nextUrl.searchParams.get("next")) ?? "/app";
  return NextResponse.redirect(new URL(next, request.url));
}

function issuerFromClaims(claims: Record<string, unknown> | null | undefined): string | null {
  const configured = process.env.CLERK_ISSUER_DOMAIN?.trim();
  const issuer = typeof claims?.iss === "string" ? claims.iss.replace(/\/$/, "") : "";
  const allowed = new Set([
    SHARED_DEVELOPMENT_ISSUER,
    configured ? `https://${configured.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : "",
  ]);
  return issuer && allowed.has(issuer) ? issuer : null;
}

function verifiedEmail(claims: Record<string, unknown> | null | undefined): string | null {
  const email = claimString(claims, "email");
  if (!email || !email.includes("@")) return null;
  if (claims?.email_verified === false) return null;
  return email;
}

function claimString(
  claims: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  const value = claims?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
