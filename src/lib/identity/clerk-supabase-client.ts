import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase client for Clerk's native third-party integration.
 * The caller supplies a Clerk session token through accessToken.
 * This module never reads a service-role key or a Supabase JWT secret.
 */
export function createClerkSupabaseClient(options: {
  supabaseUrl: string;
  publishableKey: string;
  getToken: () => Promise<string | null>;
}): SupabaseClient {
  assertPublishableSupabaseKey(options.publishableKey);
  return createClient(options.supabaseUrl, options.publishableKey, {
    accessToken: async () => options.getToken(),
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function assertPublishableSupabaseKey(key: string): void {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error("Supabase publishable key is missing.");
  }
  if (trimmed.startsWith("sb_secret")) {
    throw new Error("Service-role key refused for the Clerk Supabase client.");
  }
  const payload = jwtPayloadText(trimmed);
  if (payload.includes('"role":"service_role"') || payload.includes('"role": "service_role"')) {
    throw new Error("Service-role key refused for the Clerk Supabase client.");
  }
}

function jwtPayloadText(value: string): string {
  const parts = value.split(".");
  if (parts.length < 2) return "";
  try {
    const body = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(body, "base64").toString("utf8");
  } catch {
    return "";
  }
}
