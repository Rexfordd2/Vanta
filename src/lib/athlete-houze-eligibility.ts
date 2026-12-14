import { AgeBandSchema, isMinorAgeBand, isUnder13 } from "@/lib/trust/age-band";

/**
 * Who may turn on Athlete Houze sharing from Vanta.
 *
 * Follows Vanta's youth rules: adults may share; 13 to 17 need the guardian
 * consent already recorded at signup; under 13 and accounts with no age group
 * on file cannot share.
 */
export function athleteHouzeSharingEligibility(
  settings: unknown
): { ok: true } | { ok: false; message: string } {
  const record =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : {};
  const band = AgeBandSchema.safeParse(record.age_band);
  if (!band.success) {
    return {
      ok: false,
      message:
        "Your age group isn't on file yet, so sharing can't be turned on. Contact support to add it.",
    };
  }
  if (isUnder13(band.data)) {
    return {
      ok: false,
      message: "Sharing with Athlete Houze isn't available for athletes under 13.",
    };
  }
  if (isMinorAgeBand(band.data)) {
    const attested =
      typeof record.guardian_attestation_at === "string" &&
      record.guardian_attestation_at.length > 0;
    if (!attested) {
      return {
        ok: false,
        message:
          "A parent or guardian's consent needs to be on file before sharing can be turned on. Contact support.",
      };
    }
  }
  return { ok: true };
}
