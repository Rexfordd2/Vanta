import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createBrowserClient: vi.fn(),
  getSupabaseUrl: vi.fn(() => "https://example.supabase.co"),
  getSupabaseAnonKey: vi.fn(() => "public-anon-key"),
}));

vi.mock("@supabase/ssr", () => ({
  createBrowserClient: mocks.createBrowserClient,
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseUrl: mocks.getSupabaseUrl,
  getSupabaseAnonKey: mocks.getSupabaseAnonKey,
}));

import { getSupabaseBrowserClient } from "@/lib/supabase/client";

describe("Supabase browser client auth storage", () => {
  beforeEach(() => {
    mocks.createBrowserClient.mockClear();
    mocks.getSupabaseUrl.mockClear();
    mocks.getSupabaseAnonKey.mockClear();
  });

  it("uses the cookie-aware SSR browser client and reuses one instance", () => {
    const browserClient = { auth: { getSession: vi.fn() } };
    mocks.createBrowserClient.mockReturnValue(browserClient);

    const first = getSupabaseBrowserClient();
    const second = getSupabaseBrowserClient();

    expect(first).toBe(browserClient);
    expect(second).toBe(browserClient);
    expect(mocks.createBrowserClient).toHaveBeenCalledTimes(1);
    expect(mocks.createBrowserClient).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "public-anon-key",
      expect.objectContaining({ accessToken: expect.any(Function) })
    );
    const options = mocks.createBrowserClient.mock.calls[0]?.[2] as {
      accessToken: () => Promise<string | null>;
    };
    expect(options.accessToken.toString()).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});
