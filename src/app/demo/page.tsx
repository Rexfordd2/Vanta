import type { Metadata } from "next";
import { DemoShowcase } from "./demo-showcase";

export const metadata: Metadata = {
  title: "Investor Demo — Vanta",
  description:
    "See how Vanta turns a recorded rep into a coach-reviewed score, a targeted cue, and measurable proof of improvement.",
  robots: { index: false, follow: false },
};

/**
 * /demo — Investor showcase route.
 *
 * Narrative: Coach Rivera watches Elijah Carter go from a 48 baseline to a 69
 * on first-step acceleration over three sessions. The page shows the full loop:
 * capture → analysis → coach review → retry → improvement → trial closed.
 *
 * This page is intentionally self-contained: all data is seeded, no auth
 * required, no real CV dependency.
 */
export default function DemoPage() {
  return <DemoShowcase />;
}
