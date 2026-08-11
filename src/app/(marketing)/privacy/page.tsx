import { LegalPage } from "@/components/marketing/legal-page";

export const metadata = {
  title: "Privacy",
  description: "Vanta private beta privacy notice for coaches, athletes, and beta leads.",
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
            "Vanta is not available for self-service use by children under 13. Athletes ages 13–17 may participate only with a parent or legal guardian and through an authorized coach or program workflow.",
            "Coaches and program administrators must have authority to create athlete seats, submit footage, and make feedback available to athletes. Schools should use Vanta with the permissions and agreements required for student records.",
          ],
        },
        {
          title: "What we collect",
          body: [
            "We collect account details such as names, work emails, program information, role and athlete-seat relationships when a coach requests beta access or manages a team account.",
            "We also collect rep captures, uploaded video or audio, analysis results, review notes, optional music metadata, support messages, and limited product telemetry needed to operate and secure the service.",
          ],
        },
        {
          title: "How we use data",
          body: [
            "We use submitted information to onboard coaches, manage athlete seats, deliver movement breakdowns, support human coach review, troubleshoot the service, prevent misuse, and improve scoring reliability and correction clarity.",
            "Vanta does not sell personal information or use athlete data for cross-context behavioral advertising. Vanta does not automatically message recruiters or other third parties.",
          ],
        },
        {
          title: "Who can access it",
          body: [
            "Coach accounts can access athlete data associated with their team or invited athlete seats. Athletes can access the feedback their coach makes available to them. Access should be removed when a coach, staff member, or athlete leaves a program.",
            "Infrastructure and product service providers may process data on our behalf under contractual obligations. Billing providers receive payment data only when live checkout is enabled.",
            "Real-athlete reporting to Athlete Houze or NIL Roster is disabled during this beta unless a future athlete-specific linking and consent flow is expressly enabled. Synthetic test events are kept separate from athlete records.",
          ],
        },
        {
          title: "Retention, security, and requests",
          body: [
            "We retain data while an account is active and as reasonably needed for the service, security, legal obligations, and dispute prevention. Beta data may be deleted when it is no longer needed or when a valid request is completed.",
            "We use access controls and reasonable safeguards, but no system is completely secure. Do not upload medical records, government identifiers, or unrelated sensitive information.",
            "To request access, correction, export, or deletion, or to ask a privacy question, email monstermasteryfb@gmail.com. We may verify identity and authority before acting.",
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
