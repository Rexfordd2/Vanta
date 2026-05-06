import type { Metadata } from "next";
import { DemoShowcase } from "./demo-showcase";

export const metadata: Metadata = {
  title: "Product Demo — Vanta",
  description:
    "Walkthrough: captured rep → score and cue → coach review → retry and improvement. Seeded data for performance and coaching teams.",
  robots: { index: false, follow: false },
};

/**
 * /demo — Product showcase route.
 *
 * Narrative: Coach Rivera watches Elijah Carter go from a 48 baseline to a 69
 * on first-step acceleration over three sessions. The page shows the full loop:
 * capture → analysis → coach review → retry → improvement → trial closed.
 *
 * This page is intentionally self-contained: all data is seeded, no auth
 * required, no live computer-vision pipeline dependency.
 */
export default function DemoPage() {
  return <DemoShowcase />;
}
