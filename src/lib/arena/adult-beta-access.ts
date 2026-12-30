import { AgeBandSchema, type AgeBand } from "@/lib/trust/age-band";

/**
 * Adults-only beta games (Collapse Runner first) are open only to athletes
 * whose saved age band is 18_plus. A missing or unknown age band is treated
 * as not an adult, so nobody gets in by leaving the field empty.
 */
export type AdultBetaAccess =
  | { allowed: true }
  | { allowed: false; reason: "under_18" | "age_unknown"; message: string };

export const ADULT_BETA_UNDER_18_COPY =
  "This game is open to athletes 18 and over during the beta.";
export const ADULT_BETA_AGE_UNKNOWN_COPY =
  "This game is open to athletes 18 and over during the beta. Add your age group in your profile to play.";

export function ageBandFromSettings(settings: unknown): AgeBand | null {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
  const parsed = AgeBandSchema.safeParse((settings as Record<string, unknown>).age_band);
  return parsed.success ? parsed.data : null;
}

export function adultBetaAccess(ageBand: AgeBand | null): AdultBetaAccess {
  if (ageBand === "18_plus") return { allowed: true };
  if (ageBand == null) {
    return { allowed: false, reason: "age_unknown", message: ADULT_BETA_AGE_UNKNOWN_COPY };
  }
  return { allowed: false, reason: "under_18", message: ADULT_BETA_UNDER_18_COPY };
}
