import { LegalPage } from "@/components/marketing/legal-page";
import { MARKETING_COPY } from "@/modules/marketing/content";
import { PRODUCT_CLAIM_GUARDS } from "@/lib/trust/product-claims";

export const metadata = {
  title: "Terms",
  description: "Vanta terms for coach subscriptions, athlete seats, and beta access.",
};

export default function TermsPage() {
  return (
    <LegalPage
      label="Terms"
      title="Terms for coach subscriptions and athlete seats"
      intro={MARKETING_COPY.legal.termsIntro}
      sections={[
        {
          title: "Pricing and subscriptions",
          body: [
            "The first paid offer is a coach subscription. Athlete seats are attached to the coach account or program account that purchases access.",
            "Beta pricing, included athlete seats, and future overages may change as Vanta moves from staged billing to live checkout.",
          ],
        },
        {
          title: "Acceptable use",
          body: [
            "You may use Vanta only for lawful coaching, training, and athlete development purposes. You may not reverse engineer the service, misuse athlete data, or upload content you do not have the right to use.",
            "Coaches are responsible for ensuring they have appropriate authority to manage athlete seats, invite staff, and upload training footage for their program. Invites do not create public athlete exposure.",
          ],
        },
        {
          title: "Videos and performance data",
          body: [
            "Training videos and derived performance metrics are private by default. Access uses short-lived signed URLs. Public bucket access is not used for athlete media.",
            "See /video-data-use for the product explanation of capture, analysis, coach review, and deletion paths.",
          ],
        },
        {
          title: "Feedback and product changes",
          body: [
            "During beta, features may change quickly. We may modify scoring presentation, correction workflows, or access limits as we learn from coach usage.",
            "If you provide product feedback, you agree that Vanta may use it to improve the service without owing compensation.",
          ],
        },
        {
          title: "Service limits",
          body: [
            PRODUCT_CLAIM_GUARDS.noCoachReplacement,
            PRODUCT_CLAIM_GUARDS.noMedicalRecommendation,
            PRODUCT_CLAIM_GUARDS.noDiagnosis,
            PRODUCT_CLAIM_GUARDS.noInjuryPreventionGuarantee,
            PRODUCT_CLAIM_GUARDS.noRecruitingGuarantee,
            PRODUCT_CLAIM_GUARDS.noUnsupportedAccuracy,
            "To the maximum extent allowed by law, the service is provided on an as-available basis during beta, and liability is limited to amounts paid by the customer for the affected service period. Final liability language requires attorney review.",
          ],
        },
      ]}
    />
  );
}
