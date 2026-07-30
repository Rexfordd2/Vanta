import { LegalPage } from "@/components/marketing/legal-page";
import { MARKETING_COPY } from "@/modules/marketing/content";
import { PRODUCT_CLAIM_GUARDS } from "@/lib/trust/product-claims";

export const metadata = {
  title: "Privacy",
  description: "Vanta privacy information for coaches, athletes, and beta leads.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      label="Privacy"
      title="Privacy for coach-led athlete feedback"
      intro={MARKETING_COPY.legal.privacyIntro}
      sections={[
        {
          title: "What we collect",
          body: [
            "We collect account details such as names, emails, program information, age-band attestations for athletes, optional guardian contact for minors, and athlete-seat relationships when a coach invites athletes or manages a team account.",
            "We also collect rep captures (training videos), analysis results, review notes, and product telemetry that help coaches understand movement quality. Videos are stored in private buckets and accessed via short-lived signed URLs.",
          ],
        },
        {
          title: "How we use data",
          body: [
            "We use submitted information to onboard coaches, support athlete-seat management, deliver movement breakdowns, and operate coach review workflows.",
            "We may analyze aggregated, de-identified usage patterns to improve scoring reliability, correction clarity, and product performance. Analytics events are scrubbed to avoid emails, raw video URLs, and other direct identifiers.",
          ],
        },
        {
          title: "Who can access it",
          body: [
            "Coach accounts can access athlete data and rep-analysis outputs associated with their team or invited athlete seats. Athletes can access their own captures and feedback. Inviting an athlete does not make their profile or videos public.",
            "Service providers that host infrastructure, analytics, or payment systems may process data on our behalf under contractual obligations to protect it.",
          ],
        },
        {
          title: "Youth athletes",
          body: [
            "Self-service signup for under-13 athletes is blocked until an approved compliant guardian flow exists. Athletes aged 13–17 must provide a guardian email and attestation during signup. Profile and video sharing remain disabled by default.",
            "These product controls are operational safeguards, not a legal determination of COPPA or similar obligations. See the attorney-review list for open compliance questions.",
          ],
        },
        {
          title: "Retention and requests",
          body: [
            "Operational retention targets are described in the Vanta Data Map (operator documentation). Exact legal retention periods require attorney review and may vary by jurisdiction and account type.",
            "You can request account deletion or a data export from Settings (athletes) or via Support. Requests are queued for operator fulfillment and are not instantaneous automatic wipes.",
            "Contact path: /support. Related: /video-data-use, /terms, /beta-consent.",
          ],
        },
        {
          title: "Product limits (not medical or recruiting advice)",
          body: [
            PRODUCT_CLAIM_GUARDS.noDiagnosis,
            PRODUCT_CLAIM_GUARDS.noMedicalRecommendation,
            PRODUCT_CLAIM_GUARDS.noInjuryPreventionGuarantee,
            PRODUCT_CLAIM_GUARDS.noRecruitingGuarantee,
            PRODUCT_CLAIM_GUARDS.noCoachReplacement,
          ],
        },
      ]}
    />
  );
}
