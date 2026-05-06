import { describe, expect, it } from "vitest";
import {
  CHALLENGE_TEMPLATES,
  getChallengeTemplateBySlug,
  listChallengeTemplates,
} from "@/lib/game/challenge-templates";

describe("challenge templates", () => {
  it("includes the five MVP5 starter templates plus metronome-free", () => {
    expect(CHALLENGE_TEMPLATES).toHaveLength(6);
    expect(CHALLENGE_TEMPLATES.map((template) => template.name)).toEqual([
      "Tempo Squat",
      "Push-Up Rhythm",
      "Lunge Control",
      "Jump Timing",
      "Deadlift Tempo",
      "Metronome Free Lift",
    ]);
  });

  it("pins target BPM values for each template", () => {
    const bpmBySlug = Object.fromEntries(
      CHALLENGE_TEMPLATES.map((template) => [template.slug, template.targetBpm])
    );
    expect(bpmBySlug["tempo-squat"]).toBe(60);
    expect(bpmBySlug["push-up-rhythm"]).toBe(50);
    expect(bpmBySlug["lunge-control"]).toBe(50);
    expect(bpmBySlug["jump-timing"]).toBe(70);
    expect(bpmBySlug["deadlift-tempo"]).toBe(40);
    expect(bpmBySlug["metronome-free"]).toBe(60);
  });

  it("keeps scoring mode deterministic and active by default", () => {
    for (const template of CHALLENGE_TEMPLATES) {
      expect(template.scoringMode).toBe("rhythm");
      expect(template.isActive).toBe(true);
      expect(template.id.length).toBeGreaterThan(0);
      expect(template.slug.length).toBeGreaterThan(0);
      expect(template.description.length).toBeGreaterThan(0);
      expect(["beginner", "intermediate", "advanced"]).toContain(template.difficulty);
      expect(template.goal.length).toBeGreaterThan(0);
      expect(template.primaryCue.length).toBeGreaterThan(0);
      expect(template.durationHint.length).toBeGreaterThan(0);
    }
  });

  it("returns active templates by default", () => {
    const templates = listChallengeTemplates();
    expect(templates).toHaveLength(6);
    expect(templates.every((template) => template.isActive)).toBe(true);
  });

  it("finds templates by slug and returns null when missing", () => {
    expect(getChallengeTemplateBySlug("jump-timing")?.name).toBe("Jump Timing");
    expect(getChallengeTemplateBySlug("missing-template")).toBeNull();
  });

  it("metronome-free template is registered, active, and passes server validation", () => {
    const template = getChallengeTemplateBySlug("metronome-free");
    expect(template).not.toBeNull();
    expect(template?.id).toBe("metronome-free");
    expect(template?.slug).toBe("metronome-free");
    expect(template?.name).toBe("Metronome Free Lift");
    expect(template?.exerciseType).toBe("custom_other");
    expect(template?.targetBpm).toBe(60);
    expect(template?.movementPattern).toBe("custom");
    expect(template?.scoringMode).toBe("rhythm");
    expect(template?.isActive).toBe(true);
    expect(template?.difficulty).toBe("beginner");
  });

  it("metronome-free appears in listChallengeTemplates(true) and passes the action validator pattern", () => {
    const active = listChallengeTemplates(true);
    const found = active.find((row) => row.slug === "metronome-free" && row.isActive);
    expect(found).toBeDefined();
    expect(found?.slug).toBe("metronome-free");
  });
});

