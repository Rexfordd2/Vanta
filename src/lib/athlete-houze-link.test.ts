import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  completeAthleteHouzeLink,
  disconnectAthleteHouzeLink,
  loadAthleteHouzeLinkConfig,
  normalizePairingCode,
} from "./athlete-houze-link";
import { applyAgeGroupStep, athleteHouzeSharingEligibility } from "./athlete-houze-eligibility";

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

describe("Athlete Houze age-group step", () => {
  const NOW = "2026-12-20T12:00:00.000Z";

  it("says why sharing is blocked", () => {
    expect(athleteHouzeSharingEligibility({})).toMatchObject({ ok: false, reason: "age_missing" });
    expect(athleteHouzeSharingEligibility({ age_band: "under_13" })).toMatchObject({
      ok: false,
      reason: "under_13",
    });
    expect(athleteHouzeSharingEligibility({ age_band: "13_to_15" })).toMatchObject({
      ok: false,
      reason: "guardian_missing",
    });
  });

  it("saves an adult's age group and keeps other settings", () => {
    const result = applyAgeGroupStep(
      { profile_sharing_enabled: false, theme: "dark" },
      { ageBand: "18_plus" },
      NOW,
    );
    expect(result).toEqual({
      ok: true,
      ageBand: "18_plus",
      settings: {
        profile_sharing_enabled: false,
        theme: "dark",
        age_band: "18_plus",
        guardian_email: null,
        guardian_attestation_at: null,
      },
    });
    if (result.ok) expect(athleteHouzeSharingEligibility(result.settings)).toEqual({ ok: true });
  });

  it("needs a guardian's email and consent for 13 to 17", () => {
    expect(applyAgeGroupStep({}, { ageBand: "16_to_17" }, NOW).ok).toBe(false);
    expect(
      applyAgeGroupStep({}, { ageBand: "16_to_17", guardianEmail: "not-an-email", guardianAttestation: true }, NOW).ok,
    ).toBe(false);
    expect(
      applyAgeGroupStep({}, { ageBand: "13_to_15", guardianEmail: "parent@example.test" }, NOW).ok,
    ).toBe(false);

    const result = applyAgeGroupStep(
      {},
      { ageBand: "13_to_15", guardianEmail: " Parent@Example.test ", guardianAttestation: true },
      NOW,
    );
    expect(result).toMatchObject({
      ok: true,
      settings: { age_band: "13_to_15", guardian_email: "parent@example.test", guardian_attestation_at: NOW },
    });
    if (result.ok) expect(athleteHouzeSharingEligibility(result.settings)).toEqual({ ok: true });
  });

  it("records under 13 but sharing stays off", () => {
    const result = applyAgeGroupStep({}, { ageBand: "under_13", guardianAttestation: true }, NOW);
    expect(result).toMatchObject({ ok: true, settings: { age_band: "under_13", guardian_attestation_at: null } });
    if (result.ok) {
      expect(athleteHouzeSharingEligibility(result.settings)).toMatchObject({ ok: false, reason: "under_13" });
    }
  });

  it("never changes an age group already on file", () => {
    expect(applyAgeGroupStep({ age_band: "18_plus" }, { ageBand: "16_to_17" }, NOW).ok).toBe(false);
    expect(applyAgeGroupStep({ age_band: "under_13" }, { ageBand: "18_plus" }, NOW).ok).toBe(false);
    // A 13 to 17 athlete without consent can add consent, but not switch to 18 or older.
    expect(applyAgeGroupStep({ age_band: "16_to_17" }, { ageBand: "18_plus" }, NOW).ok).toBe(false);
    expect(
      applyAgeGroupStep(
        { age_band: "16_to_17" },
        { ageBand: "16_to_17", guardianEmail: "parent@example.test", guardianAttestation: true },
        NOW,
      ).ok,
    ).toBe(true);
  });

  it("rejects an unknown age group", () => {
    expect(applyAgeGroupStep({}, { ageBand: "adult" as never }, NOW).ok).toBe(false);
  });
});
