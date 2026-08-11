import { LegalPage } from "@/components/marketing/legal-page";

export const metadata = {
  title: "Terms",
  description: "Vanta private beta terms for coach accounts and athlete seats.",
};

export default function TermsPage() {
  return (
    <LegalPage
      label="Terms · Private beta"
      title="Terms for coach accounts and athlete seats"
      intro="Effective August 10, 2026. By creating an account or using Vanta, you agree to these private beta terms."
      sections={[
        {
          title: "Eligibility and authority",
          body: [
            "You must be at least 13 to use Vanta. If you are 13–17, a parent or legal guardian must review and accept these terms and supervise your participation.",
            "Coaches and program administrators represent that they have authority to manage athlete seats, invite staff, upload training footage, and share feedback for their program. Vanta is not available for self-service use by children under 13.",
          ],
        },
        {
          title: "Private beta and billing",
          body: [
            "Vanta is a changing private beta. Features, scoring presentation, storage limits, integrations, and access may change, pause, or be removed.",
            "Billing is handled manually unless live checkout is shown. Any paid offer, included seats, renewal terms, and cancellation details will be presented before payment. Beta pricing may change prospectively.",
          ],
        },
        {
          title: "Your content and acceptable use",
          body: [
            "You keep ownership of footage, audio, notes, and other content you submit. You grant Vanta a limited license to host, process, reproduce, and display that content only as needed to provide, secure, and improve the service.",
            "You may upload only content you have the right and permission to use. You may not misuse athlete data, impersonate others, attempt unauthorized access, reverse engineer protected parts of the service, or use Vanta unlawfully.",
          ],
        },
        {
          title: "Coaching limits",
          body: [
            "Vanta supports human coaching decisions. Analysis and scores may be incomplete or wrong and do not replace qualified coaching judgment, medical advice, diagnosis, rehabilitation, or return-to-play evaluation.",
            "Vanta does not guarantee performance improvement, scholarships, roster selection, NIL deals, or recruiting outcomes. Automatic recruiter outreach and real-athlete cross-app reporting are disabled during this beta unless expressly enabled through a future consent flow.",
          ],
        },
        {
          title: "Suspension and third-party services",
          body: [
            "We may suspend or end access to protect athletes, other users, the service, or legal obligations, including for misuse or security risk.",
            "Vanta may rely on hosting, database, analytics, music, and payment providers. Their services may be unavailable or subject to separate terms.",
          ],
        },
        {
          title: "Disclaimers and liability",
          body: [
            "To the maximum extent permitted by law, Vanta is provided as available and without warranties during beta. Nothing in these terms limits rights that cannot lawfully be limited.",
            "To the maximum extent permitted by law, Vanta's aggregate liability for claims related to the service is limited to the greater of $100 or the amount you paid Vanta in the six months before the event giving rise to the claim.",
          ],
        },
        {
          title: "Changes and contact",
          body: [
            "We may update these terms as the beta changes. Material changes apply prospectively after notice. Continued use after the stated effective date means you accept the updated terms.",
            "Questions, cancellations, or legal notices may be sent to monstermasteryfb@gmail.com.",
          ],
        },
      ]}
    />
  );
}
