import { LegalPage } from "@/components/marketing/legal-page";

export const metadata = {
  title: "Video & data use",
  description:
    "How Vanta handles athlete training videos and performance data — private by default.",
};

export default function VideoDataUsePage() {
  return (
    <LegalPage
      label="Video & data use"
      title="How Vanta uses training video and performance data"
      intro="This page explains product behavior for captures, analysis, coach access, and deletion. It is an operational explanation, not legal advice."
      sections={[
        {
          title: "What is captured",
          body: [
            "Athletes or coaches may upload or record short training clips for supported movements. The product may extract pose landmarks and compute movement scores and coaching cues.",
            "Clips are stored in private storage buckets. There is no public bucket access for athlete videos. Playback uses short-lived signed URLs.",
          ],
        },
        {
          title: "Who can see it",
          body: [
            "The owning athlete and coaches on teams that athlete belongs to can access captures according to role-based rules (RLS).",
            "Coach invitation connects an athlete seat to a team roster. It does not publish a public athlete profile or enable public video sharing. Profile and video sharing stay disabled by default.",
          ],
        },
        {
          title: "Analysis labels",
          body: [
            "Results are labeled as Automated analysis or Coach-reviewed so provenance is clear. Low-confidence outcomes are shown with low-confidence language and may route to coach review.",
            "Vanta does not diagnose injuries, provide medical advice, guarantee injury prevention, or guarantee recruiting outcomes. It does not replace a qualified coach.",
          ],
        },
        {
          title: "Deletion and export",
          body: [
            "Athletes can delete owned video files from their account (storage objects cleared; score history may remain for coaching continuity until a full account deletion is fulfilled).",
            "Account deletion and full data export are requested from Settings and fulfilled by operators. Contact /support if you cannot access Settings.",
          ],
        },
        {
          title: "Retention",
          body: [
            "Operator retention targets are documented in docs/VANTA_DATA_MAP.md. Binding legal retention schedules require attorney review.",
          ],
        },
      ]}
    />
  );
}
