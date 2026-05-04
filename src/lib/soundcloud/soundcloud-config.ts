/**
 * SoundCloud server configuration (secrets stay on the server; never expose to the client).
 */

export type SoundCloudServerConfig = {
  clientId: string;
  clientSecret: string;
  /** Optional today; required for authorization-code flows. */
  redirectUri: string | null;
  apiBaseUrl: string;
  authBaseUrl: string;
};

export type SoundCloudReadiness = {
  configured: boolean;
  missing: string[];
};

function trimEnv(key: string): string | undefined {
  const v = process.env[key];
  if (v == null) return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

/**
 * Safe readiness for UI and guards: never includes secret values.
 */
export function getSoundCloudReadiness(): SoundCloudReadiness {
  const missing: string[] = [];
  if (!trimEnv("SOUNDCLOUD_CLIENT_ID")) missing.push("SOUNDCLOUD_CLIENT_ID");
  if (!trimEnv("SOUNDCLOUD_CLIENT_SECRET")) missing.push("SOUNDCLOUD_CLIENT_SECRET");
  return {
    configured: missing.length === 0,
    missing,
  };
}

/**
 * Returns config when both client id and secret are set; otherwise null.
 */
export function getSoundCloudServerConfigOrNull(): SoundCloudServerConfig | null {
  const readiness = getSoundCloudReadiness();
  if (!readiness.configured) return null;
  const clientId = trimEnv("SOUNDCLOUD_CLIENT_ID")!;
  const clientSecret = trimEnv("SOUNDCLOUD_CLIENT_SECRET")!;
  const redirectUri = trimEnv("SOUNDCLOUD_REDIRECT_URI") ?? null;
  const apiBaseUrl = trimEnv("SOUNDCLOUD_API_BASE_URL") ?? "https://api.soundcloud.com";
  const authBaseUrl = trimEnv("SOUNDCLOUD_AUTH_BASE_URL") ?? "https://secure.soundcloud.com";
  return { clientId, clientSecret, redirectUri, apiBaseUrl, authBaseUrl };
}
