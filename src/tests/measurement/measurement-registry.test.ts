import { describe, expect, it } from "vitest";
import { TRAINING_GAME_CHALLENGES } from "@/lib/game/training-game-config";
import { ARENA_GAME_PACK } from "@/lib/arena/game-pack";
import { CAPTURE_PROFILES } from "@/lib/motion-capture/capture-profiles";
import { MovementIdSchema } from "@/types/movements";
import {
  ARENA_PROFILE_MAP,
  MEASUREMENT_PROFILES,
  METRICS,
  NEVER_INFERRED,
  PROFILE_BY_CHALLENGE,
  resolveMeasurementProfile,
} from "@/lib/measurement";

describe("movement-profile registry", () => {
  it("gives every training-game challenge its own dedicated profile", () => {
    for (const c of TRAINING_GAME_CHALLENGES) {
      const p = PROFILE_BY_CHALLENGE.get(c.id);
      expect(p, c.id).toBeDefined();
      expect(resolveMeasurementProfile({ challengeId: c.id })?.id).toBe(p!.id);
    }
    // Challenges that share an exercise type still get different profiles.
    expect(PROFILE_BY_CHALLENGE.get("apoc-escape-the-collapse")!.id).not.toBe(PROFILE_BY_CHALLENGE.get("trial-first-step-explosion")!.id);
    expect(PROFILE_BY_CHALLENGE.get("apoc-outrun-the-horde")!.id).not.toBe(PROFILE_BY_CHALLENGE.get("trial-reactive-agility")!.id);
  });

  it("maps every live Arena game option", () => {
    for (const g of ARENA_GAME_PACK) {
      if (g.slug === "just-lift") continue; // measured per Just Lift challenge
      const options = g.options.length ? g.options : [{ id: "*" }];
      for (const o of options) {
        const p = resolveMeasurementProfile({ arenaGame: g.slug, arenaOption: o.id });
        expect(p, `${g.slug}:${o.id}`).not.toBeNull();
      }
    }
    expect(resolveMeasurementProfile({ arenaGame: "react" })!.family).toBe("device_clock");
    for (const [k, v] of Object.entries(ARENA_PROFILE_MAP)) if (k.startsWith("beat-drop:")) expect(v.rhythm).toBe(true);
  });

  it("keeps V1 movement ids on profiles for history", () => {
    for (const p of MEASUREMENT_PROFILES) {
      if (p.legacyMovementId) expect(MovementIdSchema.safeParse(p.legacyMovementId).success, p.id).toBe(true);
      if (p.captureProfileId) expect(CAPTURE_PROFILES[p.captureProfileId], p.id).toBeDefined();
    }
    for (const v1 of ["first-step-acceleration", "sprint-mechanics", "basic-jump-takeoff", "landing-mechanics"]) {
      expect(resolveMeasurementProfile({ movementId: v1 })?.group).toBe("core");
    }
  });

  it("has unique ids, known metrics and every field a profile must define", () => {
    const ids = MEASUREMENT_PROFILES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of MEASUREMENT_PROFILES) {
      for (const m of p.metrics) expect(METRICS[m], `${p.id}:${m}`).toBeDefined();
      expect(p.startCondition.length, p.id).toBeGreaterThan(0);
      expect(p.endCondition.length, p.id).toBeGreaterThan(0);
      expect(p.segmentation.length, p.id).toBeGreaterThan(0);
      expect(p.abstainWhen.length, p.id).toBeGreaterThan(0);
      if (p.family === "cyclic") expect(p.cyclic, p.id).toBeDefined();
      if (p.family !== "device_clock") {
        expect(p.supportedViews.length, p.id).toBeGreaterThan(0);
        expect(p.requiredLandmarks.length, p.id).toBeGreaterThan(0);
      }
    }
  });

  it("never offers a metric that pose alone can't support", () => {
    for (const id of Object.keys(METRICS)) for (const w of NEVER_INFERRED) expect(id.includes(w), id).toBe(false);
    for (const p of MEASUREMENT_PROFILES.filter((x) => x.group === "apocalyptic")) {
      if (p.family !== "acceleration" && p.family !== "direction_change") expect(p.notInferred.length).toBeGreaterThan(0);
    }
  });

  it("only uses reaction time where a stimulus input is declared", () => {
    for (const p of MEASUREMENT_PROFILES) {
      if (p.metrics.includes("reaction_time_ms")) expect([...p.optionalInputs, ...p.requiredInputs]).toContain("stimulus");
    }
    expect(PROFILE_BY_CHALLENGE.get("trial-reactive-agility")!.requiredInputs).toContain("stimulus");
  });
});

describe("registry document", () => {
  it("matches the registry (run scripts/generate-measurement-registry.mjs after changes)", async () => {
    const { readFileSync } = await import("node:fs");
    const { renderRegistryMarkdown } = await import("@/lib/measurement/registry-doc");
    expect(readFileSync("docs/VANTA_V2_MEASUREMENT_REGISTRY.md", "utf8")).toBe(renderRegistryMarkdown());
  });
});
