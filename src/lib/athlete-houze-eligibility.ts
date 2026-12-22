import { z } from "zod";
import type { Json } from "@/lib/supabase/database.types";
import {
  AgeBandSchema,
  isMinorAgeBand,
  isUnder13,
  type AgeBand,
} from "@/lib/trust/age-band";

/**
 * Who may turn on Athlete Houze sharing from Vanta.
 *
 * Follows Vanta's youth rules: adults may share; 13 to 17 need a parent or
 * guardian's consent on file; under 13 and accounts with no age group on file
 * cannot share.
 *
 * `reason` tells the Settings card whether the athlete can fix it themselves
 * with the age-group step (`age_missing`, `guardian_missing`) or not
 * (`under_13`).
 */
export type AthleteHouzeIneligibleReason = "age_missing" | "under_13" | "guardian_missing";

export type AthleteHouzeEligibility =
  | { ok: true }
  | { ok: false; reason: AthleteHouzeIneligibleReason; message: string };

const INELIGIBLE_MESSAGES: Record<AthleteHouzeIneligibleReason, string> = {
  age_missing: "Add your age group to turn on sharing with Athlete Houze.",
  under_13: "Sharing with Athlete Houze isn't available for athletes under 13.",
  guardian_missing:
    "Athletes 13 to 17 need a parent or guardian's consent before sharing can be turned on.",
};

function asRecord(settings: unknown): Record<string, unknown> {
  return settings && typeof settings === "object" && !Array.isArray(settings)
    ? (settings as Record<string, unknown>)
    : {};
}

function hasGuardianAttestation(record: Record<string, unknown>): boolean {
  return (
    typeof record.guardian_attestation_at === "string" &&
    record.guardian_attestation_at.length > 0
  );
}

function ineligible(reason: AthleteHouzeIneligibleReason): AthleteHouzeEligibility {
  return { ok: false, reason, message: INELIGIBLE_MESSAGES[reason] };
}

export function athleteHouzeSharingEligibility(settings: unknown): AthleteHouzeEligibility {
  const record = asRecord(settings);
  const band = AgeBandSchema.safeParse(record.age_band);
  if (!band.success) return ineligible("age_missing");
  if (isUnder13(band.data)) return ineligible("under_13");
  if (isMinorAgeBand(band.data) && !hasGuardianAttestation(record)) {
    return ineligible("guardian_missing");
  }
  return { ok: true };
}

/**
 * The age-group step on the Athlete Houze sharing card.
 *
 * An athlete with no age group on file picks one. Athletes 13 to 17 also give a
 * parent or guardian's email and confirm that the guardian agreed. An athlete
 * whose age group is 13 to 17 but who has no guardian consent on file can add
 * the consent, but can't change the age group.
 *
 * Once an age group is on file it can't be changed here, so a younger athlete
 * can't later pick "18 or older" to skip the guardian step. Support can
 * correct a wrong age group.
 */
export const AgeGroupStepSchema = z
  .object({
    ageBand: AgeBandSchema,
    guardianEmail: z.string().trim().max(254).optional().default(""),
    guardianAttestation: z.boolean().optional().default(false),
  })
  .superRefine((val, ctx) => {
    if (!isMinorAgeBand(val.ageBand) || isUnder13(val.ageBand)) return;
    if (!z.string().email().safeParse(val.guardianEmail).success) {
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
  });

export type AgeGroupStepInput = z.input<typeof AgeGroupStepSchema>;

const AGE_GROUP_STEP_ERRORS: Record<string, string> = {
  invalid_input: "Pick your age group.",
  guardian_email_required: "Enter a parent or guardian's email address.",
  guardian_attestation_required:
    "Confirm that your parent or guardian agreed to sharing.",
  already_on_file:
    "Your age group is already on file. Contact support if it needs to change.",
  age_group_mismatch:
    "Your age group on file is different. Contact support if it needs to change.",
};

export type AgeGroupStepResult =
  | { ok: true; settings: Json; ageBand: AgeBand }
  | { ok: false; error: string };

/**
 * Works out the new `athlete_profiles.settings` for the age-group step, or why
 * it can't be saved. Pure, so the rules can be tested without a database.
 */
export function applyAgeGroupStep(
  existingSettings: unknown,
  input: AgeGroupStepInput,
  nowIso = new Date().toISOString()
): AgeGroupStepResult {
  const parsed = AgeGroupStepSchema.safeParse(input);
  if (!parsed.success) {
    const code = parsed.error.issues[0]?.message ?? "invalid_input";
    return {
      ok: false,
      error: AGE_GROUP_STEP_ERRORS[code] ?? AGE_GROUP_STEP_ERRORS.invalid_input,
    };
  }

  const record = asRecord(existingSettings);
  const current = athleteHouzeSharingEligibility(record);
  if (current.ok || current.reason === "under_13") {
    return { ok: false, error: AGE_GROUP_STEP_ERRORS.already_on_file };
  }
  if (current.reason === "guardian_missing" && record.age_band !== parsed.data.ageBand) {
    return { ok: false, error: AGE_GROUP_STEP_ERRORS.age_group_mismatch };
  }

  const band = parsed.data.ageBand;
  const minor = isMinorAgeBand(band) && !isUnder13(band);
  const settings = {
    ...record,
    age_band: band,
    guardian_email: minor ? parsed.data.guardianEmail.trim().toLowerCase() : null,
    guardian_attestation_at: minor ? nowIso : null,
  } as Json;
  return { ok: true, settings, ageBand: band };
}
