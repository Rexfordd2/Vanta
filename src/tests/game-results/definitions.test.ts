import { describe, expect, it } from "vitest";
import { GAME_RESULT_DEFINITIONS, gameResultDefinition, resolveGameResultKey } from "@/lib/game-results";
import { ARENA_PROFILE_MAP, PROFILES_BY_ID, resolveMeasurementProfile } from "@/lib/measurement/profiles";
import { METRICS } from "@/lib/measurement/catalog";
import { TRAINING_GAME_CHALLENGES } from "@/lib/game/training-game-config";
import { ARENA_GAME_PACK } from "@/lib/arena/game-pack";
import { storedVisionProfile } from "@/lib/vision/stored";

const BEAT_METRICS = new Set(["beat_offset_mean_abs_ms", "beat_offset_sd_ms", "beats_on_time_pct"]);

describe("per-game result definitions", () => {
  it("cover every Arcade challenge and every Arena camera option", () => {
    for (const c of TRAINING_GAME_CHALLENGES) expect(gameResultDefinition(`arcade:${c.id}`), c.id).not.toBeNull();
    for (const g of ARENA_GAME_PACK) {
      if (g.slug === "react" || g.slug === "just-lift") continue;
      for (const o of g.options) expect(gameResultDefinition(`arena:${g.slug}:${o.id}`), `${g.slug}:${o.id}`).not.toBeNull();
    }
    for (const obj of ["rhythm", "technique", "consistency"]) expect(gameResultDefinition(`arena:just-lift:${obj}`)).not.toBeNull();
    expect(new Set(GAME_RESULT_DEFINITIONS.map((d) => d.key)).size).toBe(GAME_RESULT_DEFINITIONS.length);
  });

  it("only use measurements the game's profile actually produces", () => {
    for (const d of GAME_RESULT_DEFINITIONS) {
      const profile = d.measurementProfileId
        ? PROFILES_BY_ID.get(d.measurementProfileId)
        : d.key.startsWith("arcade:")
          ? resolveMeasurementProfile({ challengeId: d.key.slice("arcade:".length) })
          : null;
      const specs = [d.headline, ...d.metrics];
      for (const s of specs) {
        if (s.ref.kind !== "metric") continue;
        expect(METRICS, `${d.key} ${s.ref.id}`).toHaveProperty(s.ref.id);
        if (!profile) continue;
        const ok = (profile.metrics as readonly string[]).includes(s.ref.id) || (BEAT_METRICS.has(s.ref.id) && (d.capture.needsBeats || s.settle === "rhythm"));
        expect(ok, `${d.key} uses ${s.ref.id}, which ${profile.id} doesn't measure`).toBe(true);
      }
      if (d.measurementProfileId) {
        const [, game, option] = d.key.split(":");
        expect(ARENA_PROFILE_MAP[`${game}:${option}`]?.profileId).toBe(d.measurementProfileId);
      }
      expect(d.capture.rules.length).toBeGreaterThan(0);
      if (specs.some((s) => s.settle === "rhythm" && s === d.headline)) expect(d.capture.needsBeats).toBe(true);
    }
  });

  it("rank phone Flight and Launch in technique bands, and never on height or time", () => {
    for (const d of GAME_RESULT_DEFINITIONS.filter((x) => /^arena:(flight|launch):/.test(x.key))) {
      expect(d.rank).toBe("tiers");
      expect(d.headline.ref.kind).toBe("overall");
      expect(d.notes.join(" ")).toMatch(/jump mat|timing gates/);
    }
  });

  it("resolve the definition for an attempt", () => {
    expect(resolveGameResultKey({ challengeId: "trial-vertical-power" })).toBe("arcade:trial-vertical-power");
    expect(resolveGameResultKey({ arenaGame: "perfect-rep", arenaOption: "landing-mechanics", challengeId: "trial-deceleration-control" })).toBe("arena:perfect-rep:landing-mechanics");
    expect(resolveGameResultKey({ arenaGame: "just-lift", objective: "rhythm", challengeId: "just-lift-squat-tempo-control" })).toBe("arena:just-lift:rhythm");
    expect(resolveGameResultKey({ arenaGame: "just-lift", objective: "velocity", challengeId: "just-lift-squat-tempo-control" })).toBe("arcade:just-lift-squat-tempo-control");
    expect(resolveGameResultKey({ arenaGame: "react" })).toBeNull();
    expect(resolveGameResultKey({ challengeId: "unknown" })).toBeNull();
  });

  it("measure stored Arena clips with the Arena option's profile, not the stored drill id", () => {
    expect(storedVisionProfile({ arenaGame: "perfect-rep", arenaOption: "landing-mechanics", challengeId: "trial-deceleration-control" })?.id).toBe("core.landing-mechanics");
    expect(storedVisionProfile({ arenaGame: "beat-drop", arenaOption: "lunge", challengeId: "just-lift-squat-tempo-control" })?.id).toBe("just-lift.lunge-flow-challenge");
    expect(storedVisionProfile({ arenaGame: "just-lift", challengeId: "just-lift-push-up-rhythm-test" })?.id).toBe("just-lift.push-up-rhythm-test");
    expect(storedVisionProfile({ challengeId: "trial-vertical-power" })?.id).toBe("trial.vertical-power");
  });
});
