import type {
  BetaLeadRecord,
  BillingCustomerRecord,
  InsertDto,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

export async function createBetaLead(
  client: SupabaseTypedClient,
  input: InsertDto<"beta_leads">
): Promise<BetaLeadRecord> {
  const { data, error } = await client
    .from("beta_leads")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(data, error, "Unable to create beta lead");
}

export async function upsertBillingCustomer(
  client: SupabaseTypedClient,
  input: InsertDto<"billing_customers">
): Promise<BillingCustomerRecord> {
  const { data, error } = await client
    .from("billing_customers")
    .upsert(input, {
      onConflict: "profile_id",
    })
    .select("*")
    .single();

  return assertSupabaseSingleResult(
    data,
    error,
    "Unable to upsert billing customer"
  );
}

export async function getBillingCustomerByProfileId(
  client: SupabaseTypedClient,
  profileId: string
) {
  const { data, error } = await client
    .from("billing_customers")
    .select("*")
    .eq("profile_id", profileId)
    .maybeSingle();

  return assertSupabaseResult(
    data,
    error,
    "Unable to fetch billing customer"
  );
}
