/**
 * Expected Supabase Auth signup / enrollment policy for controlled invite-only beta.
 *
 * Remote Auth settings are enforced via the Supabase Management API
 * (`disable_signup=true`). This module documents the release contract so
 * preflight and unit tests can assert the intended policy without embedding
 * credentials or calling the Management API from CI.
 */
export const VANTA_AUTH_SIGNUP_POLICY = {
  disableSignup: true,
  externalEmailEnabled: true,
  /** mailer_autoconfirm must remain false (confirmation required). */
  confirmationRequired: true,
  secureEmailChange: true,
  smtpEnabled: true,
  smtpHost: "smtp.resend.com",
  smtpPort: "465",
  smtpAdminEmail: "no-reply@mail.vanta.athletehouze.com",
  smtpSenderName: "Vanta",
  siteUrlHost: "vanta-beta.vercel.app",
  emailSentRateLimitPerHour: 30,
  /** No external OAuth/OIDC provider may create unknown users for this beta. */
  externalProvidersMustBeDisabled: true,
  publicSelfServiceSignup: "invite-required",
} as const;

export type VantaAuthSignupPolicy = typeof VANTA_AUTH_SIGNUP_POLICY;
