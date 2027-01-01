import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const probeSpotifyWebApi = vi.fn();

vi.mock("@/lib/spotify/spotify-client", () => ({
  probeSpotifyWebApi: (...args: unknown[]) => probeSpotifyWebApi(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => {
    throw new Error("diagnostic route touched the admin client");
  },
}));

import { GET as getReadiness } from "@/app/api/internal/readiness/route";
import { GET as getSpotifyProbe } from "@/app/api/internal/spotify-probe/route";
import {
  getProductionReadiness,
  isReadinessAuthorised,
} from "@/lib/server/readiness";

const SECRET = "readiness-secret-value";
const SENTINEL_ENDPOINT = "https://analytics.example.test/private-ingest";
const SENTINEL_APP_URL = "https://user:secret-pass@preview.example.test/app";

describe("internal diagnostic authorization", () => {
  const previous = {
    secret: process.env.INTERNAL_READINESS_SECRET,
    analytics: process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT,
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };

  beforeEach(() => {
    probeSpotifyWebApi.mockReset();
    delete process.env.INTERNAL_READINESS_SECRET;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT = SENTINEL_ENDPOINT;
    process.env.NEXT_PUBLIC_APP_URL = SENTINEL_APP_URL;
  });

  afterEach(() => {
    restore("INTERNAL_READINESS_SECRET", previous.secret);
    restore("NEXT_PUBLIC_ANALYTICS_ENDPOINT", previous.analytics);
    restore("NEXT_PUBLIC_APP_URL", previous.appUrl);
    restore("NEXT_PUBLIC_SUPABASE_URL", previous.supabaseUrl);
    restore("NEXT_PUBLIC_SUPABASE_ANON_KEY", previous.anon);
    restore("SUPABASE_SERVICE_ROLE_KEY", previous.service);
  });

  it("rejects a missing, blank, or mismatched readiness secret", () => {
    expect(isReadinessAuthorised(null)).toBe(false);
    expect(isReadinessAuthorised(SECRET)).toBe(false);

    process.env.INTERNAL_READINESS_SECRET = "   ";
    expect(isReadinessAuthorised(SECRET)).toBe(false);
    expect(isReadinessAuthorised("   ")).toBe(false);

    process.env.INTERNAL_READINESS_SECRET = SECRET;
    expect(isReadinessAuthorised(null)).toBe(false);
    expect(isReadinessAuthorised("")).toBe(false);
    expect(isReadinessAuthorised("wrong-token")).toBe(false);
    expect(isReadinessAuthorised(`${SECRET} `)).toBe(false);
    expect(isReadinessAuthorised(SECRET)).toBe(true);
  });

  it("returns 401 from readiness and does not disclose configuration when the secret is absent", async () => {
    const response = await getReadiness(new Request("http://localhost/api/internal/readiness"));
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(401);
    expect(body).toEqual({ error: "Unauthorized. Provide a valid Bearer token." });
    expect(serialized).not.toContain("checks");
    expect(serialized).not.toContain(SENTINEL_ENDPOINT);
    expect(serialized).not.toContain("secret-pass");
    expect(serialized).not.toContain("stripe");
  });

  it("returns the same readiness denial for a wrong bearer token", async () => {
    process.env.INTERNAL_READINESS_SECRET = SECRET;
    const response = await getReadiness(
      new Request("http://localhost/api/internal/readiness", {
        headers: { Authorization: "Bearer wrong-token" },
      })
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Unauthorized. Provide a valid Bearer token.",
    });
  });

  it("does not echo configured endpoints in an authorized readiness payload", async () => {
    process.env.INTERNAL_READINESS_SECRET = SECRET;
    const readiness = await getProductionReadiness();
    const serialized = JSON.stringify(readiness);

    expect(serialized).not.toContain(SENTINEL_ENDPOINT);
    expect(serialized).not.toContain("secret-pass");
    expect(serialized).not.toContain("user:secret-pass");
    expect(readiness.checks.find((check) => check.id === "analytics_endpoint")?.status).toBe("ok");
    expect(readiness.checks.find((check) => check.id === "next_public_app_url")?.message).toMatch(
      /credentials are omitted/i
    );
  });

  it("does not call Spotify when the readiness secret is absent", async () => {
    const response = await getSpotifyProbe(
      new Request("http://localhost/api/internal/spotify-probe")
    );
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(JSON.stringify(body)).not.toContain(SENTINEL_ENDPOINT);
    expect(probeSpotifyWebApi).not.toHaveBeenCalled();
  });

  it("runs the Spotify probe only after the bearer secret matches", async () => {
    process.env.INTERNAL_READINESS_SECRET = SECRET;
    probeSpotifyWebApi.mockResolvedValue({
      configured: false,
      tokenStatus: "skipped",
      tokenHttpStatus: null,
      searchStatus: "skipped",
      searchHttpStatus: null,
      normalizedResultCount: null,
    });

    const denied = await getSpotifyProbe(
      new Request("http://localhost/api/internal/spotify-probe", {
        headers: { Authorization: "Bearer wrong-token" },
      })
    );
    expect(denied.status).toBe(401);
    expect(probeSpotifyWebApi).not.toHaveBeenCalled();

    const allowed = await getSpotifyProbe(
      new Request("http://localhost/api/internal/spotify-probe", {
        headers: { Authorization: `Bearer ${SECRET}` },
      })
    );
    expect(allowed.status).toBe(200);
    expect(probeSpotifyWebApi).toHaveBeenCalledTimes(1);
    const body = await allowed.json();
    expect(body.success).toBe(true);
    expect(body.data.tokenStatus).toBe("skipped");
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });
});

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
