import { describe, expect, it, vi, afterEach } from "vitest";
import {
  authorizeAthleteRepVideoPlayback,
  authorizeCoachRepVideoPlayback,
  isPlausibleRepCaptureId,
  REP_VIDEO_SIGNED_URL_TTL_SECONDS,
  REP_VIDEO_PLAYBACK_CACHE_CONTROL,
  logPlaybackDiagnostic,
} from "@/lib/rep-analysis/rep-video-authorization";

const VALID_CAPTURE_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function athleteOwnerClient(videoPath: string | null = "ath-1/s/r/clip.mp4") {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: videoPath
                ? { video_path: videoPath, athlete_id: "ath-1" }
                : { video_path: null, athlete_id: "ath-1" },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };
}

function coachClient(opts: {
  videoPath?: string | null;
  teamIds?: string[];
  hasMembership?: boolean;
}) {
  const {
    videoPath = "ath-1/s/r/clip.mp4",
    teamIds = ["team-1"],
    hasMembership = true,
  } = opts;

  return {
    from: (table: string) => {
      if (table === "rep_captures") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  video_path: videoPath,
                  athlete_id: "ath-1",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "team_coaches") {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: teamIds.map((team_id) => ({ team_id })),
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "team_athletes") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                eq: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: hasMembership ? { id: "membership-1" } : null,
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

describe("isPlausibleRepCaptureId", () => {
  it("accepts UUID-shaped capture ids", () => {
    expect(isPlausibleRepCaptureId(VALID_CAPTURE_ID)).toBe(true);
  });

  it("rejects path-like capture ids containing slashes", () => {
    expect(isPlausibleRepCaptureId("cap/with/slash")).toBe(false);
  });

  it("rejects tampered capture ids with parent-directory segments", () => {
    expect(isPlausibleRepCaptureId("../x")).toBe(false);
  });
});

describe("authorizeAthleteRepVideoPlayback", () => {
  it("allows athlete owner", async () => {
    const decision = await authorizeAthleteRepVideoPlayback(
      athleteOwnerClient() as never,
      "ath-1",
      VALID_CAPTURE_ID
    );

    expect(decision.allowed).toBe(true);
    if (decision.allowed) {
      expect(decision.videoPath).toBe("ath-1/s/r/clip.mp4");
      expect(decision.expiresInSeconds).toBe(REP_VIDEO_SIGNED_URL_TTL_SECONDS);
    }
  });

  it("denies empty athlete id as unauthenticated", async () => {
    const client = { from: vi.fn() };
    const decision = await authorizeAthleteRepVideoPlayback(
      client as never,
      "",
      VALID_CAPTURE_ID
    );

    expect(decision).toEqual({ allowed: false, reason: "unauthenticated" });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("denies path-like capture id as not_found without DB lookup", async () => {
    const client = { from: vi.fn() };
    const decision = await authorizeAthleteRepVideoPlayback(
      client as never,
      "ath-1",
      "cap/with/slash"
    );

    expect(decision).toEqual({ allowed: false, reason: "not_found" });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("denies tampered capture id as not_found without DB lookup", async () => {
    const client = { from: vi.fn() };
    const decision = await authorizeAthleteRepVideoPlayback(
      client as never,
      "ath-1",
      "../x"
    );

    expect(decision).toEqual({ allowed: false, reason: "not_found" });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("returns missing_video when capture has no stored clip", async () => {
    const decision = await authorizeAthleteRepVideoPlayback(
      athleteOwnerClient(null) as never,
      "ath-1",
      VALID_CAPTURE_ID
    );

    expect(decision).toEqual({ allowed: false, reason: "missing_video" });
  });
});

describe("authorizeCoachRepVideoPlayback", () => {
  it("allows linked coach", async () => {
    const decision = await authorizeCoachRepVideoPlayback(
      coachClient({}) as never,
      "coach-1",
      VALID_CAPTURE_ID
    );

    expect(decision.allowed).toBe(true);
  });

  it("denies unlinked coach", async () => {
    const decision = await authorizeCoachRepVideoPlayback(
      coachClient({ hasMembership: false }) as never,
      "coach-x",
      VALID_CAPTURE_ID
    );

    expect(decision).toEqual({ allowed: false, reason: "forbidden" });
  });

  it("denies removed coach with no active team_coaches rows", async () => {
    const decision = await authorizeCoachRepVideoPlayback(
      coachClient({ teamIds: [] }) as never,
      "coach-old",
      VALID_CAPTURE_ID
    );

    expect(decision).toEqual({ allowed: false, reason: "forbidden" });
  });

  it("denies empty coach id as unauthenticated", async () => {
    const client = { from: vi.fn() };
    const decision = await authorizeCoachRepVideoPlayback(
      client as never,
      "",
      VALID_CAPTURE_ID
    );

    expect(decision).toEqual({ allowed: false, reason: "unauthenticated" });
    expect(client.from).not.toHaveBeenCalled();
  });
});

describe("playback minting constants", () => {
  it("bounds signed URL TTL to fifteen minutes or less", () => {
    expect(REP_VIDEO_SIGNED_URL_TTL_SECONDS).toBeLessThanOrEqual(60 * 15);
    expect(REP_VIDEO_SIGNED_URL_TTL_SECONDS).toBe(60 * 15);
  });

  it("uses private no-store cache control for playback minting wrappers", () => {
    expect(REP_VIDEO_PLAYBACK_CACHE_CONTROL).toContain("private");
    expect(REP_VIDEO_PLAYBACK_CACHE_CONTROL).toContain("no-store");
  });
});

describe("logPlaybackDiagnostic", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs reason-only diagnostics without signed URLs", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    logPlaybackDiagnostic("playback_request_denied", { reason: "forbidden" });

    expect(infoSpy).toHaveBeenCalledWith("[playback] playback_request_denied", {
      reason: "forbidden",
      role: null,
      refreshed: false,
    });
    expect(JSON.stringify(infoSpy.mock.calls)).not.toMatch(/https?:\/\//);
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain("signedUrl");
  });
});
