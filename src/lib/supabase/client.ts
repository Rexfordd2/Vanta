import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";
import type { Database } from "./database.types";

let browserClient: ReturnType<typeof createBrowserClient<Database>> | undefined;

export function getSupabaseBrowserClient() {
  if (!browserClient) {
    browserClient = createBrowserClient<Database>(
      getSupabaseUrl(),
      getSupabaseAnonKey(),
      {
        accessToken: async () => {
          const clerk = (
            globalThis as {
              Clerk?: { session?: { getToken: () => Promise<string | null> } };
            }
          ).Clerk;
          if (!clerk?.session) return null;
          return (await clerk.session.getToken()) ?? null;
        },
      }
    );
  }

  return browserClient;
}

// Do not eagerly initialize here — calling getSupabaseBrowserClient() at module
// evaluation time throws when env vars are absent (e.g. demo mode, CI preview).
// Callers must invoke getSupabaseBrowserClient() at call-site instead.
