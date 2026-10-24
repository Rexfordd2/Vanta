import type { Metadata } from "next";
import { KpiDashboard } from "./kpi-dashboard";

export const metadata: Metadata = {
  title: "Internal Dashboard — Vanta",
  robots: { index: false, follow: false },
};

/**
 * /internal/dashboard — Lightweight KPI dashboard for founders and early beta.
 *
 * Access (production): admin session only — trusted JWT `app_metadata.role === "admin"`
 * in both middleware (`/internal/*`) and `getInternalDatabaseAnalyticsAction`.
 *
 * Demo mode: seeded coach workspace + session-local analytics queue.
 * Production: database aggregates from `analytics_events` (admin + service role),
 * plus clearly labeled session-only diagnostics and ingestion status.
 */
export default function InternalDashboardPage() {
  return <KpiDashboard />;
}
