import { LegalPage } from "@/components/marketing/legal-page";
import { MARKETING_COPY } from "@/modules/marketing/content";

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
            "We collect account details such as names, work emails, program information, and athlete-seat relationships when a coach requests beta access or manages a team account.",
            "We also collect rep captures, analysis results, review notes, and product telemetry that help coaches understand movement quality and improve athlete feedback loops.",
          ],
        },
        {
          title: "How we use data",
          body: [
            "We use submitted information to onboard coaches, support athlete-seat management, deliver movement breakdowns, and operate coach review workflows.",
            "We may analyze aggregated, de-identified usage patterns to improve scoring reliability, correction clarity, and product performance.",
          ],
        },
        {
          title: "Who can access it",
          body: [
            "Coach accounts can access athlete data and rep-analysis outputs associated with their team or invited athlete seats. Athletes can access the feedback their coach makes available to them.",
            "Service providers that host infrastructure, analytics, or payment systems may process data on our behalf under contractual obligations to protect it.",
          ],
        },
        {
          title: "Retention and requests",
          body: [
            "We retain data for as long as needed to provide the service, comply with legal obligations, and maintain reasonable business records for coach accounts.",
            "If you need to update or delete your information, contact Vanta through your onboarding channel and we will review the request in line with applicable law.",
          ],
        },
      ]}
    />
  );
}
