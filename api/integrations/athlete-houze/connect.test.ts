import { beforeEach, describe, expect, it, vi } from "vitest";

const athleteId = "96bf779f-d03a-4fa5-bcc7-7bbd69f0fd53";
const identityId = "75bf779f-d03a-4fa5-bcc7-7bbd69f0fd53";

const mock = vi.hoisted(() => ({
  getUser: vi.fn(),
  pairing: vi.fn(),
  config: vi.fn(),
  partnerAckConfig: vi.fn(),
  partnerAck: vi.fn(),
  createClient: vi.fn(),
  upsert: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => mock.createClient(...args),
}));

vi.mock("../../_lib/athleteHouzePairing", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../../_lib/athleteHouzePairing")>();
  return {
    ...real,
    loadPreviewPairingConfig: () => mock.config(),
    completePreviewOwnedPairing: (...args: unknown[]) => mock.pairing(...args),
    loadPartnerAckConfig: () => mock.partnerAckConfig(),
    postOptionalPartnerAcknowledgment: (...args: unknown[]) =>
      mock.partnerAck(...args),
  };
});

import { POST } from "./connect";

const origin = "https://vanta-preview-test.vercel.app";
const valid = { connectCode: "AHVT-ABCD-2345", athleteConsent: true };
const sourceUser = "9a76b680-4523-4852-9721-eaa1bc943f1c";
const testToken = "synthetic-preview-token-not-real";
const linkedAck = {
  ok: true as const,
  ack: { athleteId, identityId },
};
const linkedBody = {
  status: "linked",
  premiumAccessActive: false,
  enrollmentKind: "production",
  athleteId,
  identityId,
};

function makeRequest(
  body: unknown = valid,
  overrides: { headers?: Record<string, string | undefined>; method?: string } = {},
): Request {
  const base: Record<string, string> = {
    origin,
    "content-type": "application/json",
    authorization: "Bearer " + testToken,
  };
  if (overrides.headers) {
    for (const [key, value] of Object.entries(overrides.headers)) {
      if (value === undefined) delete base[key.toLowerCase()];
      else base[key] = value;
    }
  }
  return new Request(
    "https://vanta-preview-test.vercel.app/api/integrations/athlete-houze/connect",
    {
      method: overrides.method ?? "POST",
      headers: base,
      body: JSON.stringify(body),
    },
  );
}

describe("preview-only Vanta pairing HTTP guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL =
      "https://independent-vanta-test.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
    mock.config.mockReturnValue({
      endpoint:
        "https://houze-beta-test.vercel.app/api/integrations/vanta/complete-link",
      vantaPreviewOrigin: origin,
      secret: "a".repeat(40),
    });
    mock.partnerAckConfig.mockReturnValue(null);
    mock.partnerAck.mockResolvedValue({ ok: true });
    mock.createClient.mockImplementation(() => ({
      auth: { getUser: mock.getUser },
      from: () => ({
        upsert: mock.upsert,
      }),
    }));
    mock.getUser.mockResolvedValue({
      data: { user: { id: sourceUser } },
      error: null,
    });
    mock.pairing.mockResolvedValue(linkedAck);
    mock.upsert.mockResolvedValue({ error: null });
    mock.fetch.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    vi.stubGlobal("fetch", mock.fetch);
  });

  it("fails closed when preview-only integration is disabled", async () => {
    mock.config.mockReturnValue(null);
    const res = await POST(makeRequest());
    expect(res.status).toBe(503);
    expect(mock.createClient).not.toHaveBeenCalled();
    expect(mock.pairing).not.toHaveBeenCalled();
  });

  it("rejects wrong origin, consent omission, and injected athlete IDs before authentication", async () => {
    for (const request of [
      makeRequest(valid, {
        headers: {
          origin: "https://evil.example",
          "content-type": "application/json",
          authorization: "Bearer " + testToken,
        },
      }),
      makeRequest({ connectCode: valid.connectCode, athleteConsent: false }),
      makeRequest({ ...valid, externalAthleteId: "different-user" }),
      makeRequest({ ...valid, backfillConsented: true }),
    ]) {
      const res = await POST(request);
      expect([400, 403]).toContain(res.status);
    }
    expect(mock.getUser).not.toHaveBeenCalled();
  });

  it("requires a valid verified bearer session", async () => {
    const request = makeRequest(valid, {
      headers: {
        origin,
        "content-type": "application/json",
        authorization: undefined,
      },
    });
    const res = await POST(request);
    expect(res.status).toBe(401);
    expect(mock.createClient).not.toHaveBeenCalled();
    expect(mock.pairing).not.toHaveBeenCalled();

    mock.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    const denied = await POST(makeRequest());
    expect(denied.status).toBe(401);
    expect(mock.pairing).not.toHaveBeenCalled();
  });

  it("verifies the browser token with source GoTrue, persists enrollment, and never advertises premium access", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(linkedBody);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mock.getUser).toHaveBeenCalledWith(testToken);
    const call = mock.pairing.mock.calls[0][0];
    expect(call.payload.externalAthleteId).toBe(sourceUser);
    expect(call.payload.athleteConsent).toBe(true);
    expect(call.payload.backfillConsented).toBe(false);
    expect(JSON.stringify(call)).not.toContain("different-user");
    expect(JSON.stringify(call)).not.toContain("email");
    expect(mock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: sourceUser,
        houze_athlete_id: athleteId,
        consent_scope: "restricted",
        status: "linked",
        disconnected_at: null,
        last_error: null,
      }),
      { onConflict: "user_id" },
    );
    expect(mock.partnerAck).not.toHaveBeenCalled();
  });

  it("optionally posts partner acknowledgment without flipping pairing success on ack failure", async () => {
    mock.partnerAckConfig.mockReturnValue({
      endpoint:
        "https://houze-beta-test.vercel.app/api/integrations/proof-sprint/partner-acknowledgment",
      secret: "b".repeat(40),
    });
    mock.partnerAck.mockResolvedValueOnce({ ok: false });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(linkedBody);
    expect(mock.partnerAck).toHaveBeenCalledTimes(1);
    const ackCall = mock.partnerAck.mock.calls[0][0];
    expect(ackCall.athleteId).toBe(athleteId);
    expect(ackCall.externalAccountId).toBe(sourceUser);
  });

  it("compensates with a signed Houze disconnect when enrollment persistence fails", async () => {
    mock.upsert.mockResolvedValueOnce({ error: { message: "rls_denied" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "enrollment_write_failed" });
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = mock.fetch.mock.calls[0];
    expect(url).toBe(
      "https://houze-beta-test.vercel.app/api/integrations/vanta/server-disconnect",
    );
    expect(init.method).toBe("POST");
    expect(init.headers["x-ah-source"]).toBe("vanta");
    expect(init.headers["x-ah-signature"]).toMatch(/^sha256=[0-9a-f]+$/);
    expect(JSON.parse(init.body)).toEqual({ externalAthleteId: sourceUser });
  });

  it("never reports success on a rejected remote pair or unavailable source Auth", async () => {
    mock.pairing.mockResolvedValueOnce({ ok: false, code: "rejected" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
    expect(mock.upsert).not.toHaveBeenCalled();
    mock.getUser.mockRejectedValueOnce(new Error("unavailable"));
    const authFailed = await POST(makeRequest());
    expect(authFailed.status).toBe(401);
  });
});
