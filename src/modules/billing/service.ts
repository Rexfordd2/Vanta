import type { BillingCustomerRecord } from "@/lib/supabase/types";
import {
  getBillingReadiness,
  getDefaultCoachBillingSnapshot,
  getFoundingCoachPlan,
  type CoachBillingSnapshot,
} from "./plans";

interface BillingMetadata {
  athleteSeats?: {
    included?: number;
    active?: number;
  };
}

function parseBillingMetadata(metadata: BillingCustomerRecord["metadata"]) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {} as BillingMetadata;
  }

  return metadata as BillingMetadata;
}

export function getCoachBillingSnapshot(
  customer?: BillingCustomerRecord | null
): CoachBillingSnapshot {
  const fallback = getDefaultCoachBillingSnapshot();

  if (!customer) {
    return fallback;
  }

  const metadata = parseBillingMetadata(customer.metadata);
  const includedAthleteSeats =
    metadata.athleteSeats?.included ?? fallback.includedAthleteSeats;
  const activeAthleteSeats = metadata.athleteSeats?.active ?? 0;

  return {
    planKey: customer.plan_key ?? fallback.planKey,
    includedAthleteSeats,
    activeAthleteSeats,
    availableAthleteSeats: Math.max(includedAthleteSeats - activeAthleteSeats, 0),
    subscriptionStatus:
      customer.subscription_status === "active" ? "active" : "beta",
  };
}

export function getBillingLaunchOffer() {
  return {
    plan: getFoundingCoachPlan(),
    readiness: getBillingReadiness(),
  };
}
