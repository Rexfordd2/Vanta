import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";
import { MARKETING_COPY } from "@/modules/marketing/content";

describe("Vanta marketing homepage Arcade positioning", () => {
  it("connects coaching, training, and Arcade in one product story", () => {
    expect(MARKETING_COPY.hero.headline).toContain("Compete");
    expect(MARKETING_COPY.platform.items.map((item) => item.label)).toEqual([
      "Coach OS",
      "Athlete Training",
      "Arcade / The Floor",
    ]);
  });

  it("keeps Vanta Trials distinct from athlete-directed Arcade", () => {
    expect(MARKETING_COPY.trials.title).toBe(BRAND.gameMode);
    expect(MARKETING_COPY.trials.description).toContain(
      "coach-assigned correction loops"
    );
    expect(MARKETING_COPY.trials.description).toContain(
      "Arcade is the athlete-directed competition layer"
    );
  });

  it("markets all four fair competition lanes", () => {
    expect(MARKETING_COPY.floor.lanes.map((lane) => lane.name)).toEqual([
      "Open",
      "Climb",
      "Lock-In",
      "Crew",
    ]);
  });

  it("is sponsor-ready without inventing a funded cash event", () => {
    expect(MARKETING_COPY.sponsorReady.title).toContain(
      "only light up when the money and rules are real"
    );
    expect(MARKETING_COPY.sponsorReady.description).toContain(
      "will not display a fake purse"
    );

    const serialized = JSON.stringify({
      hero: MARKETING_COPY.hero,
      floor: MARKETING_COPY.floor,
      sponsorReady: MARKETING_COPY.sponsorReady,
    });

    expect(serialized).not.toMatch(/\$\s*\d[\d,]*/);
    expect(serialized).not.toContain("Nike");
    expect(serialized).not.toContain("Adidas");
  });

  it("keeps the public promise evidence-led rather than casino-led", () => {
    expect(BRAND.promise).toContain("movement-specific coaching feedback");
    expect(BRAND.promise).toContain("verified Arcade competition");
    expect(BRAND.antiPatterns).toContain(
      "participant-funded prize pots without separate regulated architecture"
    );
  });
});
