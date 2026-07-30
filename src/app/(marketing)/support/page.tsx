import { LegalPage } from "@/components/marketing/legal-page";

export const metadata = {
  title: "Support",
  description: "Contact and support paths for Vanta privacy, access, and product help.",
};

export default function SupportPage() {
  return (
    <LegalPage
      label="Support"
      title="Contact and support"
      intro="Use these paths for product help, privacy requests, and beta program questions. Prefer in-product Settings for deletion and export requests when you can sign in."
      sections={[
        {
          title: "Account deletion and data export",
          body: [
            "Signed-in athletes: Settings → Privacy & data → request deletion or export.",
            "If you cannot sign in, email your coach program contact or the Vanta onboarding channel used for your beta invite and include the email on the account.",
            "Requests are queued for operator review. They are not instant automatic wipes.",
          ],
        },
        {
          title: "Video and access issues",
          body: [
            "For missing captures, signed-URL playback problems, or coach roster access, contact your coach first, then the Vanta onboarding channel.",
            "Security or suspected unauthorized access: follow the incident response steps in docs/VANTA_INCIDENT_RESPONSE.md and rotate credentials if instructed.",
          ],
        },
        {
          title: "Legal and policy pages",
          body: [
            "/privacy · /terms · /video-data-use · /beta-consent",
          ],
        },
        {
          title: "Operator note",
          body: [
            "Public contact email and SLA language should be confirmed by the program owner and attorney before marketing them as contractual commitments. Until then, use your established beta onboarding channel.",
          ],
        },
      ]}
    />
  );
}
