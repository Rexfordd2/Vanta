import "server-only";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  planVantaOutboxWrite,
  storeVantaOutboxRow,
  type VantaOutboxStatus,
  type VantaOutboxStore,
  type VantaOutboxWrite,
} from "@/lib/athlete-houze-outbox";
import type { DeliveryResult, VantaAssessmentReport } from "@/lib/athlete-houze-reporter";

type LooseTable = {
  select: (columns: string) => {
    eq: (column: string, value: string) => {
      maybeSingle: () => Promise<{
        data: { status: VantaOutboxStatus } | null;
        error: { message: string } | null;
      }>;
    };
  };
  upsert: (
    row: VantaOutboxWrite,
    options: { onConflict: string },
  ) => Promise<{ error: { message: string } | null }>;
};

function table(): LooseTable {
  return getSupabaseAdminClient().from(
    "athlete_houze_delivery_outbox" as never,
  ) as unknown as LooseTable;
}

export function createVantaOutboxStore(): VantaOutboxStore | null {
  try {
    getSupabaseAdminClient();
  } catch {
    return null;
  }
  return {
    readStatus: async (eventId) => {
      const { data, error } = await table().select("status").eq("event_id", eventId).maybeSingle();
      if (error) return null;
      return data?.status ?? null;
    },
    save: async (row) => {
      const { error } = await table().upsert(row, { onConflict: "vanta_user_id,event_id" });
      return !error;
    },
  };
}

type RememberedDelivery =
  | (DeliveryResult & { audience?: "canary" | "consented" })
  | { ok: false; skipped: true; reason: string; audience?: "canary" | "consented" };

export async function rememberConsentedVantaDelivery(input: {
  enrollment: "linked" | "missing";
  assessment: Omit<VantaAssessmentReport, "externalAthleteId" | "syntheticTestData">;
  delivery: RememberedDelivery;
}): Promise<void> {
  if ("audience" in input.delivery && input.delivery.audience === "canary") return;
  const planned = planVantaOutboxWrite(input);
  if (!planned) return;
  const store = createVantaOutboxStore();
  if (!store) return;
  await storeVantaOutboxRow(store, planned);
}
