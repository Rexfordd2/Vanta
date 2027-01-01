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
            "A person on the Vanta team reviews each request, so deletion and export are not instant.",
          ],
        },
        {
          title: "Video and access issues",
          body: [
            "For missing captures, playback problems, or coach roster access, contact your coach first, then the Vanta onboarding channel.",
            "If you suspect someone else has accessed your account, use /forgot-password, then tell your coach or the Vanta onboarding channel right away.",
          ],
        },
        {
          title: "Legal and policy pages",
          body: [
            "/privacy · /terms · /video-data-use · /beta-consent",
          ],
        },
      ]}
    />
  );
}
