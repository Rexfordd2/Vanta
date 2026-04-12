import { createClient } from "@supabase/supabase-js";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";
import type { Database } from "./database.types";

let browserClient: ReturnType<typeof createClient<Database>> | undefined;

export function getSupabaseBrowserClient() {
  if (!browserClient) {
    browserClient = createClient<Database>(
      getSupabaseUrl(),
      getSupabaseAnonKey()
    );
  }

  return browserClient;
}

// Do not eagerly initialize here — calling getSupabaseBrowserClient() at module
// evaluation time throws when env vars are absent (e.g. demo mode, CI preview).
// Callers must invoke getSupabaseBrowserClient() at call-site instead.
