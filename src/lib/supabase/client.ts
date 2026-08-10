import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";
import type { Database } from "./database.types";

let browserClient:
  | ReturnType<typeof createBrowserClient<Database>>
  | undefined;

/**
 * Returns the singleton browser client backed by the same Supabase auth cookies
 * used by middleware and server actions.
 *
 * Using `createClient` from `@supabase/supabase-js` here creates a separate
 * local-storage session. Vanta signs in through the cookie-aware SSR client, so
 * that separate client cannot see the authenticated user and rejects uploads
 * as expired even while protected server pages remain available.
 */
export function getSupabaseBrowserClient() {
  if (!browserClient) {
    browserClient = createBrowserClient<Database>(
      getSupabaseUrl(),
      getSupabaseAnonKey()
    );
  }

  return browserClient;
}

// Do not eagerly initialize here — calling getSupabaseBrowserClient() at module
// evaluation time throws when env vars are absent (e.g. demo mode, CI preview).
// Callers must invoke getSupabaseBrowserClient() at call-site instead.
