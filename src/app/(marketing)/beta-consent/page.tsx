import { LegalPage } from "@/components/marketing/legal-page";

export const metadata = {
  title: "Beta consent",
  description: "Closed-beta participation acknowledgements for Vanta.",
};

export default function BetaConsentPage() {
  return (
    <LegalPage
      label="Beta consent"
      title="Closed-beta participation acknowledgements"
      intro="Participating in Vanta closed beta means you understand the product is evolving and that feedback helps improve coaching workflows. This page summarizes product acknowledgements; it is not a signed legal contract unless your program separately executes one."
      sections={[
        {
          title: "What you acknowledge",
          body: [
            "Features, scoring presentation, and limits may change during beta.",
            "Training videos and performance metrics are private by default and used to deliver feedback to the athlete and authorized coaches.",
            "Automated results may be low-confidence and are not medical advice, diagnosis, injury-prevention guarantees, or recruiting guarantees.",
            "Vanta supports coaching decisions and does not replace a qualified coach.",
          ],
        },
        {
          title: "Youth athletes",
          body: [
            "Under-13 self-service signup is not available until an approved compliant implementation exists.",
            "Athletes 13–17 provide a guardian email and attestation at signup. That attestation is a product control, not a verified parental-consent system.",
          ],
        },
        {
          title: "Related surfaces",
          body: [
            "Privacy: /privacy · Terms: /terms · Video & data use: /video-data-use · Support: /support",
            "Attorney review items: docs/VANTA_ATTORNEY_REVIEW.md",
          ],
        },
      ]}
    />
  );
}
