/**
 * Youth age-band gates for Vanta.
 *
 * Conservative product rules (not legal advice):
 * - under_13: no self-service signup or invite completion without an approved
 *   COPPA-compliant implementation (currently blocked).
 * - 13_to_15 / 16_to_17: guardian email + explicit consent attestation required.
 * - 18_plus: adult self-service allowed with video/data-use acknowledgement.
 */

import { z } from "zod";
import type { Json } from "@/lib/supabase/database.types";

export const AGE_BANDS = ["under_13", "13_to_15", "16_to_17", "18_plus"] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

export const AgeBandSchema = z.enum(AGE_BANDS);

export function isMinorAgeBand(band: AgeBand): boolean {
  return band === "under_13" || band === "13_to_15" || band === "16_to_17";
}

export function isUnder13(band: AgeBand): boolean {
  return band === "under_13";
}

export const YouthSignupSchema = z
  .object({
    ageBand: AgeBandSchema,
    guardianEmail: z
      .string()
      .trim()
      .email()
      .max(254)
      .optional()
      .or(z.literal("")),
    guardianAttestation: z.boolean().optional(),
    videoDataConsent: z.boolean(),
    termsAccepted: z.boolean(),
  })
  .superRefine((val, ctx) => {
    if (!val.termsAccepted) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "terms_required",
        path: ["termsAccepted"],
      });
    }
    if (!val.videoDataConsent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "video_consent_required",
        path: ["videoDataConsent"],
      });
    }
    if (isUnder13(val.ageBand)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "under_13_blocked",
        path: ["ageBand"],
      });
    }
    if (isMinorAgeBand(val.ageBand) && !isUnder13(val.ageBand)) {
      const email = (val.guardianEmail ?? "").trim();
      if (!email) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "guardian_email_required",
          path: ["guardianEmail"],
        });
      }
      if (!val.guardianAttestation) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "guardian_attestation_required",
          path: ["guardianAttestation"],
        });
      }
    }
  });

export type YouthSignupInput = z.infer<typeof YouthSignupSchema>;

export type AthleteTrustSettings = {
  age_band: AgeBand | null;
  guardian_email: string | null;
  guardian_attestation_at: string | null;
  video_consent_at: string | null;
  profile_sharing_enabled: boolean;
  video_sharing_enabled: boolean;
};

export const DEFAULT_ATHLETE_TRUST_SETTINGS: AthleteTrustSettings = {
  age_band: null,
  guardian_email: null,
  guardian_attestation_at: null,
  video_consent_at: null,
  profile_sharing_enabled: false,
  video_sharing_enabled: false,
};

export function buildAthleteTrustSettings(
  input: YouthSignupInput,
  nowIso = new Date().toISOString()
): AthleteTrustSettings {
  const minor = isMinorAgeBand(input.ageBand) && !isUnder13(input.ageBand);
  return {
    age_band: input.ageBand,
    guardian_email: minor ? (input.guardianEmail ?? "").trim().toLowerCase() || null : null,
    guardian_attestation_at: minor && input.guardianAttestation ? nowIso : null,
    video_consent_at: input.videoDataConsent ? nowIso : null,
    profile_sharing_enabled: false,
    video_sharing_enabled: false,
  };
}

export function mergeAthleteSettingsJson(
  existing: unknown,
  trust: AthleteTrustSettings
): Json {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  return {
    ...base,
    ...trust,
  } as Json;
}

export const AGE_BAND_LABELS: Record<AgeBand, string> = {
  under_13: "Under 13",
  "13_to_15": "13–15",
  "16_to_17": "16–17",
  "18_plus": "18 or older",
};
