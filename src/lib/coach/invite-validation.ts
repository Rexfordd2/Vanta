export const INVITE_EMAIL_MAX_LENGTH = 254;

export type InviteEmailValidationError =
  | "required"
  | "too_long"
  | "invalid_format";

export type InviteEmailValidationResult =
  | { ok: true; email: string }
  | { ok: false; error: InviteEmailValidationError };

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeInviteEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function validateInviteEmail(rawValue: unknown): InviteEmailValidationResult {
  if (typeof rawValue !== "string") {
    return { ok: false, error: "required" };
  }

  const email = normalizeInviteEmail(rawValue);
  if (!email) {
    return { ok: false, error: "required" };
  }
  if (email.length > INVITE_EMAIL_MAX_LENGTH) {
    return { ok: false, error: "too_long" };
  }
  if (!SIMPLE_EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "invalid_format" };
  }

  return { ok: true, email };
}

export type InviteApiState =
  | "success"
  | "invalid_email"
  | "already_invited"
  | "already_connected"
  | "auth_failure"
  | "provider_failure"
  | "unknown_failure";

export type InviteApiResponse =
  | { state: "success"; invited: true; email: string; message: string }
  | { state: Exclude<InviteApiState, "success">; invited: false; message: string };
