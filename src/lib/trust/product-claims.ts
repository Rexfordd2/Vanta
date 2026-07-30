/**
 * Product claim language — conservative defaults for UI/copy.
 * Not legal advice; attorney review required before public marketing claims.
 */

export const PRODUCT_CLAIM_GUARDS = {
  noDiagnosis:
    "Vanta does not diagnose injuries, medical conditions, or performance disorders.",
  noInjuryPreventionGuarantee:
    "Vanta does not guarantee injury prevention or return-to-play readiness.",
  noMedicalRecommendation:
    "Vanta does not provide medical advice or treatment recommendations.",
  noRecruitingGuarantee:
    "Vanta does not guarantee college recruiting outcomes or scholarship results.",
  noUnsupportedAccuracy:
    "Vanta does not publish unsupported accuracy percentages for movement scoring.",
  noCoachReplacement:
    "Vanta supports coaching decisions and does not replace a qualified coach.",
  lowConfidenceVisible:
    "When confidence is low, results show a low-confidence label and may route to coach review.",
  automatedVsCoachReviewed:
    "Results are labeled as Automated analysis or Coach-reviewed so provenance is clear.",
} as const;

/** Short footer disclaimer for athlete result surfaces. */
export const RESULT_DISCLAIMER_SHORT =
  "Training feedback only — not medical advice, diagnosis, or a recruiting guarantee.";
