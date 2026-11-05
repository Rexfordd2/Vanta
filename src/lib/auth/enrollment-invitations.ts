import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { normalizeInviteEmail } from "@/lib/coach/invite-validation";
import {
  generateInvitationToken,
  hashInvitationToken,
  invitationTokenMatches,
} from "@/lib/auth/invitation-token";

export type EnrollmentInvitationRole = "athlete" | "coach";
export type EnrollmentInvitationStatus =
  | "pending"
  | "accepted"
  | "revoked"
  | "expired"
  | "superseded";
export type EnrollmentDeliveryStatus =
  | "pending"
  | "sent"
  | "provider_failure"
  | "suppressed";

export type EnrollmentInvitationRow =
  Database["public"]["Tables"]["enrollment_invitations"]["Row"];

export const DEFAULT_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type AdminClient = SupabaseClient<Database>;

export type CreateInvitationInput = {
  email: string;
  role: EnrollmentInvitationRole;
  invitedBy: string | null;
  teamId: string | null;
  ttlMs?: number;
  metadata?: Record<string, Json | undefined>;
};

export type CreateInvitationResult =
  | {
      ok: true;
      invitation: EnrollmentInvitationRow;
      /** Raw token for email/link construction only — never log or persist. */
      rawToken: string;
    }
  | { ok: false; reason: "invalid_email" | "invalid_scope" | "persist_failed" };

function sanitizeMetadata(
  metadata?: Record<string, Json | undefined>
): Record<string, Json> {
  if (!metadata) return {};
  const out: Record<string, Json> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (value === undefined) continue;
    // Never allow raw token / email fields into stored metadata.
    if (/token|password|secret|cookie/i.test(key)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Supersede any pending invite for the same email+role, then insert a new
 * pending row with a fresh hashed token.
 */
export async function createEnrollmentInvitation(
  admin: AdminClient,
  input: CreateInvitationInput
): Promise<CreateInvitationResult> {
  const email = normalizeInviteEmail(input.email);
  if (!email) return { ok: false, reason: "invalid_email" };

  if (input.role === "athlete" && !input.teamId) {
    return { ok: false, reason: "invalid_scope" };
  }
  if (input.role === "coach" && input.teamId) {
    return { ok: false, reason: "invalid_scope" };
  }

  const now = Date.now();
  const expiresAt = new Date(now + (input.ttlMs ?? DEFAULT_INVITATION_TTL_MS)).toISOString();
  const rawToken = generateInvitationToken();
  const tokenHash = hashInvitationToken(rawToken);

  // Supersede prior pending invites for this email+role (safe resend).
  await admin
    .from("enrollment_invitations")
    .update({
      status: "superseded",
      updated_at: new Date().toISOString(),
    })
    .eq("email", email)
    .eq("role", input.role)
    .eq("status", "pending");

  const { data, error } = await admin
    .from("enrollment_invitations")
    .insert({
      email,
      role: input.role,
      invited_by: input.invitedBy,
      team_id: input.teamId,
      token_hash: tokenHash,
      status: "pending",
      expires_at: expiresAt,
      delivery_status: "pending",
      metadata: sanitizeMetadata(input.metadata),
    })
    .select("*")
    .single();

  if (error || !data) {
    console.error(
      "[enrollment] create invitation failed:",
      error?.message ?? "no row"
    );
    return { ok: false, reason: "persist_failed" };
  }

  return { ok: true, invitation: data, rawToken };
}

export async function markInvitationDelivery(
  admin: AdminClient,
  invitationId: string,
  delivery: {
    status: EnrollmentDeliveryStatus;
    errorCode?: string | null;
    authUserId?: string | null;
  }
): Promise<void> {
  const { error } = await admin
    .from("enrollment_invitations")
    .update({
      delivery_status: delivery.status,
      delivery_error_code: delivery.errorCode ?? null,
      auth_user_id: delivery.authUserId ?? undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", invitationId);

  if (error) {
    console.error("[enrollment] delivery status update failed:", error.message);
  }
}

export async function revokeEnrollmentInvitation(
  admin: AdminClient,
  invitationId: string
): Promise<{ ok: true } | { ok: false; reason: "not_found" | "not_pending" }> {
  const { data: existing } = await admin
    .from("enrollment_invitations")
    .select("id, status")
    .eq("id", invitationId)
    .maybeSingle();

  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status !== "pending") return { ok: false, reason: "not_pending" };

  const { error } = await admin
    .from("enrollment_invitations")
    .update({
      status: "revoked",
      revoked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", invitationId)
    .eq("status", "pending");

  if (error) {
    console.error("[enrollment] revoke failed:", error.message);
    return { ok: false, reason: "not_pending" };
  }
  return { ok: true };
}

export type ResolveInvitationResult =
  | { ok: true; invitation: EnrollmentInvitationRow }
  | {
      ok: false;
      reason:
        | "missing"
        | "invalid_token"
        | "expired"
        | "revoked"
        | "used"
        | "email_mismatch"
        | "role_mismatch";
    };

/**
 * Resolve a pending invitation by raw token (+ optional email/role checks).
 * Does not consume the invitation.
 */
export async function resolveEnrollmentInvitation(
  admin: AdminClient,
  opts: {
    rawToken: string;
    email?: string;
    expectedRole?: EnrollmentInvitationRole;
  }
): Promise<ResolveInvitationResult> {
  const tokenHash = hashInvitationToken(opts.rawToken);
  const { data, error } = await admin
    .from("enrollment_invitations")
    .select("*")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !data) {
    return { ok: false, reason: "missing" };
  }

  // Defense in depth — re-check hash match with constant-time compare.
  if (!invitationTokenMatches(opts.rawToken, data.token_hash)) {
    return { ok: false, reason: "invalid_token" };
  }

  if (data.status === "revoked") return { ok: false, reason: "revoked" };
  if (data.status === "accepted" || data.status === "superseded") {
    return { ok: false, reason: "used" };
  }
  if (data.status === "expired" || new Date(data.expires_at).getTime() <= Date.now()) {
    if (data.status === "pending") {
      await admin
        .from("enrollment_invitations")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("status", "pending");
    }
    return { ok: false, reason: "expired" };
  }

  if (opts.email) {
    const normalized = normalizeInviteEmail(opts.email);
    if (normalized !== data.email) {
      return { ok: false, reason: "email_mismatch" };
    }
  }

  if (opts.expectedRole && opts.expectedRole !== data.role) {
    return { ok: false, reason: "role_mismatch" };
  }

  return { ok: true, invitation: data };
}

/**
 * Find the latest pending invitation for an Auth session email + role.
 * Used when acceptance arrives via Supabase Auth invite link (no app token in URL).
 */
/** Latest pending invitation for a verified Clerk email. Role comes from the row. */
export async function findPendingInvitationForVerifiedEmail(
  admin: AdminClient,
  email: string
): Promise<EnrollmentInvitationRow | null> {
  const normalized = normalizeInviteEmail(email);
  const { data } = await admin
    .from("enrollment_invitations")
    .select("*")
    .eq("email", normalized)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return data ?? null;
}

export async function findPendingInvitationForEmail(
  admin: AdminClient,
  email: string,
  role: EnrollmentInvitationRole
): Promise<EnrollmentInvitationRow | null> {
  const normalized = normalizeInviteEmail(email);
  const { data } = await admin
    .from("enrollment_invitations")
    .select("*")
    .eq("email", normalized)
    .eq("role", role)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return data ?? null;
}

/**
 * Race-safe single-use consumption via DB function.
 */
export async function consumeEnrollmentInvitation(
  admin: AdminClient,
  opts: {
    invitationId: string;
    authUserId: string;
    email: string;
  }
): Promise<EnrollmentInvitationRow | null> {
  const { data, error } = await admin.rpc("consume_enrollment_invitation", {
    p_invitation_id: opts.invitationId,
    p_auth_user_id: opts.authUserId,
    p_email: normalizeInviteEmail(opts.email),
  });

  if (error) {
    console.error("[enrollment] consume failed:", error.message);
    return null;
  }

  return (data as EnrollmentInvitationRow | null) ?? null;
}

export type FinalizeEnrollmentStatus =
  | "completed"
  | "already_completed"
  | "expired"
  | "revoked"
  | "invalid"
  | "no_team";

const FINALIZE_STATUSES = new Set<string>([
  "completed",
  "already_completed",
  "expired",
  "revoked",
  "invalid",
  "no_team",
]);

/**
 * Atomic profile/roster/team + invitation consumption for the current Auth user.
 * Must be invoked with the invited user's session (auth.uid()), after password setup.
 */
export async function finalizeEnrollmentInvitationAcceptance(
  client: SupabaseClient<Database>,
  fullName: string
): Promise<
  | { ok: true; status: "completed" | "already_completed" }
  | { ok: false; status: Exclude<FinalizeEnrollmentStatus, "completed" | "already_completed"> }
  | { ok: false; status: "finalize_failed" }
> {
  const { data, error } = await client.rpc(
    "finalize_enrollment_invitation_acceptance",
    { p_full_name: fullName }
  );

  if (error) {
    console.error("[enrollment] finalize failed:", error.message);
    return { ok: false, status: "finalize_failed" };
  }

  const status = String(data ?? "");
  if (status === "completed" || status === "already_completed") {
    return { ok: true, status };
  }
  if (FINALIZE_STATUSES.has(status)) {
    return {
      ok: false,
      status: status as Exclude<
        FinalizeEnrollmentStatus,
        "completed" | "already_completed"
      >,
    };
  }

  return { ok: false, status: "finalize_failed" };
}
