import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  completeAthleteHouzeLink,
  disconnectAthleteHouzeLink,
  loadAthleteHouzeLinkConfig,
  normalizePairingCode,
} from "./athlete-houze-link";
import { athleteHouzeSharingEligibility } from "./athlete-houze-eligibility";

const VANTA_USER = "00000000-0000-4000-8000-000000000777";
const IDENTITY = "00000000-0000-4000-8000-000000000888";
const SECRET = "test-secret-do-not-use-in-production";

const env = {
  ATHLETE_HOUZE_REPORT_URL: "https://houze.example.test/api/app-reports",
  ATHLETE_HOUZE_REPORT_HMAC_SECRET: SECRET,
  ATHLETE_HOUZE_REPORTING_MODE: "linked",
};

function config(fetchImpl: typeof fetch) {
  const loaded = loadAthleteHouzeLinkConfig(env);
  if (!loaded) throw new Error("config expected");
  return { ...loaded, fetchImpl };
}

describe("Athlete Houze pairing from Vanta", () => {
  it("is only available in linked mode, on the report origin", () => {
    expect(loadAthleteHouzeLinkConfig({})).toBeNull();
    expect(
      loadAthleteHouzeLinkConfig({ ...env, ATHLETE_HOUZE_REPORTING_MODE: "canary",
        ATHLETE_HOUZE_REPORT_CANARY_EXTERNAL_ID: "vanta-canary-0001",
        ATHLETE_HOUZE_REPORT_CANARY_SOURCE_ATHLETE_ID: VANTA_USER }),
    ).toBeNull();
    expect(
      loadAthleteHouzeLinkConfig({ ...env, ATHLETE_HOUZE_REPORT_URL: "http://houze.example.test/api/app-reports" }),
    ).toBeNull();
    expect(loadAthleteHouzeLinkConfig(env)).toMatchObject({
      completeLinkEndpoint: "https://houze.example.test/api/integrations/vanta/complete-link",
      serverDisconnectEndpoint: "https://houze.example.test/api/integrations/vanta/server-disconnect",
    });
  });

  it("normalizes codes and rejects anything else", () => {
    expect(normalizePairingCode(" ahva-abcd-2345 ")).toBe("AHVA-ABCD-2345");
    expect(normalizePairingCode("AHVA-ABCD-23I5")).toBeNull();
    expect(normalizePairingCode("AHNR-ABCD-2345")).toBeNull();
    expect(normalizePairingCode(42)).toBeNull();
  });

  it("sends only the signed-in Vanta id and the code, signed", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({ status: "linked", identityId: IDENTITY, reattachedCount: 0, backfillConsented: false }),
    );
    const result = await completeAthleteHouzeLink({
      config: config(fetchImpl),
      connectCode: "ahva-abcd-2345",
      vantaAthleteId: VANTA_USER,
      nowSeconds: 1_800_000_000,
    });
    expect(result).toEqual({ ok: true, identityId: IDENTITY });
    const [url, request] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://houze.example.test/api/integrations/vanta/complete-link");
    const body = String(request.body);
    expect(JSON.parse(body)).toEqual({
      connectCode: "AHVA-ABCD-2345",
      externalAthleteId: VANTA_USER,
      athleteConsent: true,
      backfillConsented: false,
    });
    const expected = createHmac("sha256", SECRET).update("1800000000.").update(body).digest("hex");
    expect(request.headers["x-ah-signature"]).toBe(`sha256=${expected}`);
    expect(request.headers["x-ah-source"]).toBe("vanta");
    expect(request.redirect).toBe("error");
  });

  it("maps Athlete Houze refusals and incomplete answers to failures", async () => {
    const cases: Array<[Response, string]> = [
      [Response.json({ code: "CONNECT_CODE_EXPIRED" }, { status: 410 }), "code_expired"],
      [Response.json({ code: "IDENTITY_CONFLICT" }, { status: 409 }), "identity_conflict"],
      [Response.json({ code: "CONNECT_CODE_INVALID" }, { status: 400 }), "code_invalid"],
      [Response.json({ code: "AUTH_INVALID" }, { status: 401 }), "rejected"],
      [new Response("", { status: 503 }), "unavailable"],
      [Response.json({ status: "linked" }), "rejected"],
      [Response.json({ status: "linked", identityId: IDENTITY, backfillConsented: true }), "rejected"],
    ];
    for (const [response, reason] of cases) {
      const result = await completeAthleteHouzeLink({
        config: config(vi.fn().mockResolvedValue(response)),
        connectCode: "AHVA-ABCD-2345",
        vantaAthleteId: VANTA_USER,
      });
      expect(result).toEqual({ ok: false, reason });
    }
    const network = await completeAthleteHouzeLink({
      config: config(vi.fn().mockRejectedValue(new Error("offline"))),
      connectCode: "AHVA-ABCD-2345",
      vantaAthleteId: VANTA_USER,
    });
    expect(network).toEqual({ ok: false, reason: "unavailable" });
  });

  it("refuses bad input without calling Athlete Houze", async () => {
    const fetchImpl = vi.fn();
    const result = await completeAthleteHouzeLink({
      config: config(fetchImpl),
      connectCode: "AHVA-ABCD-2345",
      vantaAthleteId: "not-a-uuid",
    });
    expect(result).toEqual({ ok: false, reason: "invalid_input" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("disconnects with a signed request naming only the Vanta id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ status: "disconnected" }));
    await expect(
      disconnectAthleteHouzeLink({ config: config(fetchImpl), vantaAthleteId: VANTA_USER }),
    ).resolves.toEqual({ ok: true });
    const [url, request] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://houze.example.test/api/integrations/vanta/server-disconnect");
    expect(JSON.parse(String(request.body))).toEqual({ externalAthleteId: VANTA_USER });
  });
});

describe("Athlete Houze sharing eligibility", () => {
  it("follows Vanta's youth rules", () => {
    expect(athleteHouzeSharingEligibility({ age_band: "18_plus" })).toEqual({ ok: true });
    expect(
      athleteHouzeSharingEligibility({ age_band: "16_to_17", guardian_attestation_at: "2026-08-01T00:00:00Z" }),
    ).toEqual({ ok: true });
    expect(athleteHouzeSharingEligibility({ age_band: "13_to_15" }).ok).toBe(false);
    expect(athleteHouzeSharingEligibility({ age_band: "under_13", guardian_attestation_at: "x" }).ok).toBe(false);
    expect(athleteHouzeSharingEligibility(null).ok).toBe(false);
    expect(athleteHouzeSharingEligibility({ age_band: "adult" }).ok).toBe(false);
  });
});
