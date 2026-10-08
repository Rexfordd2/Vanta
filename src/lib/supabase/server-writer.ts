import "server-only";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

/**
 * Client for server-decided score writes (challenge_attempts, rep_analyses and
 * analysis details). Those tables reject authenticated writes at the database,
 * so callers must check ownership first and always filter by athlete_id.
 *
 * Without a service-role key the athlete client is returned and the database
 * refuses the write, which fails closed.
 */
export function getServerScoreWriter(fallback: SupabaseTypedClient): SupabaseTypedClient {
  if (!hasSupabaseServiceRoleEnv()) return fallback;
  return getSupabaseAdminClient();
}
