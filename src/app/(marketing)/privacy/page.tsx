import { LegalPage } from "@/components/marketing/legal-page";
import { PRODUCT_CLAIM_GUARDS } from "@/lib/trust/product-claims";

export const metadata = {
  title: "Privacy",
  description:
    "Vanta private beta privacy information for coaches, athletes, and beta leads.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      label="Privacy · Private beta"
      title="Privacy for coach-led athlete feedback"
      intro="Effective August 10, 2026. This notice explains how Vanta handles information during its private beta."
      sections={[
        {
          title: "Eligibility and youth accounts",
          body: [
            "Vanta is not available for self-service use by children under 13. Athletes ages 13–17 may participate only through the supported guardian and authorized coach or program workflow.",
            "Coaches and program administrators must have authority to create athlete seats, submit footage, and make feedback available to athletes. Schools should use Vanta with the permissions and agreements required for student records.",
          ],
        },
        {
          title: "What we collect",
          body: [
            "We collect account details such as names, emails, program information, age-band attestations, optional guardian contact for minors, role and athlete-seat relationships, and support messages.",
            "We also collect rep captures, uploaded video or audio, analysis results, review notes, optional music metadata, and limited product telemetry needed to operate and secure the service. Athlete media is stored privately and accessed through short-lived signed URLs.",
          ],
        },
        {
          title: "How we use data",
          body: [
            "We use submitted information to onboard coaches, manage athlete seats, deliver movement breakdowns, support human coach review, troubleshoot the service, prevent misuse, and improve scoring reliability and correction clarity.",
            "Vanta does not sell personal information or use athlete data for cross-context behavioral advertising. Aggregated or de-identified product analytics are scrubbed to avoid emails, raw video URLs, and other direct identifiers.",
          ],
        },
        {
          title: "Who can access it",
          body: [
            "Coach accounts can access athlete data associated with their team or invited athlete seats. Athletes can access their own captures and feedback. Inviting an athlete does not make a profile or video public.",
            "Infrastructure and product service providers may process data on our behalf under contractual obligations. Billing providers receive payment data only when live checkout is enabled.",
            "Vanta shares assessment results with Athlete Houze only for an athlete who links their account in Settings, using a one-time code from Athlete Houze, and confirms sharing. Shared results include the movement, scores, confidence, and when the assessment happened. Videos, email addresses, and contact details are not shared. Athletes can stop sharing in Settings at any time. Athletes under 13 cannot link, and athletes 13 to 17 need guardian consent on file. Reporting to NIL Roster or other third parties is not enabled. Synthetic canary events are kept separate from real-athlete records.",
          ],
        },
        {
          title: "Retention, security, and requests",
          body: [
            "Operational retention targets are documented internally; exact legal retention periods may vary by jurisdiction and account type. Beta data may be deleted when no longer needed or when a valid request is completed.",
            "We use access controls and reasonable safeguards, but no system is completely secure. Do not upload medical records, government identifiers, or unrelated sensitive information.",
            "You can request access, correction, export, or deletion from Settings or Support. We may verify identity and authority before acting. Related paths: /support, /video-data-use, /terms, /beta-consent.",
          ],
        },
        {
          title: "Product limits",
          body: [
            PRODUCT_CLAIM_GUARDS.noDiagnosis,
            PRODUCT_CLAIM_GUARDS.noMedicalRecommendation,
            PRODUCT_CLAIM_GUARDS.noInjuryPreventionGuarantee,
            PRODUCT_CLAIM_GUARDS.noRecruitingGuarantee,
            PRODUCT_CLAIM_GUARDS.noCoachReplacement,
          ],
        },
        {
          title: "Changes",
          body: [
            "We may update this notice as the beta changes. Material changes will be posted here with a new effective date and, when appropriate, communicated through the product or onboarding channel.",
          ],
        },
      ]}
    />
  );
}
