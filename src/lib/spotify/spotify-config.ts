/**
 * Spotify server configuration (secrets stay on the server; never expose to the client).
 */

export type SpotifyServerConfig = {
  clientId: string;
  clientSecret: string;
  /** Reserved for future authorization-code OAuth. */
  redirectUri: string | null;
  apiBaseUrl: string;
  tokenUrl: string;
  /** Optional ISO 3166-1 alpha-2 market for search catalog filtering. */
  market: string | null;
};

export type SpotifyReadiness = {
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
export function getSpotifyReadiness(): SpotifyReadiness {
  const missing: string[] = [];
  if (!trimEnv("SPOTIFY_CLIENT_ID")) missing.push("SPOTIFY_CLIENT_ID");
  if (!trimEnv("SPOTIFY_CLIENT_SECRET")) missing.push("SPOTIFY_CLIENT_SECRET");
  return {
    configured: missing.length === 0,
    missing,
  };
}

/**
 * Returns config when both client id and secret are set; otherwise null.
 */
export function getSpotifyServerConfigOrNull(): SpotifyServerConfig | null {
  const readiness = getSpotifyReadiness();
  if (!readiness.configured) return null;
  const clientId = trimEnv("SPOTIFY_CLIENT_ID")!;
  const clientSecret = trimEnv("SPOTIFY_CLIENT_SECRET")!;
  const redirectUri = trimEnv("SPOTIFY_REDIRECT_URI") ?? null;
  const apiBaseUrl = trimEnv("SPOTIFY_API_BASE_URL") ?? "https://api.spotify.com";
  const tokenUrl = trimEnv("SPOTIFY_TOKEN_URL") ?? "https://accounts.spotify.com/api/token";
  const marketRaw = trimEnv("SPOTIFY_MARKET");
  const market =
    marketRaw && /^[A-Za-z]{2}$/.test(marketRaw) ? marketRaw.toUpperCase() : null;
  return { clientId, clientSecret, redirectUri, apiBaseUrl, tokenUrl, market };
}
