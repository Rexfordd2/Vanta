/** Renders docs/VANTA_V2_SCORING_REGISTRY.md and docs/VANTA_V2_EVIDENCE_INDEX.md from code. */

import { METRICS } from "@/lib/measurement/catalog";
import { EVIDENCE, EVIDENCE_BY_ID } from "./evidence";
import { GAME_RULES, SCORING_PROFILES } from "./profiles";
import { CONFIDENCE_LEVELS } from "./score";
import { SCORING_PROFILE_VERSION, SCORING_V2_VERSION, type Criterion, type CriterionRule } from "./types";

const esc = (s: string) => s.replace(/\|/g, "\\|");

const MODES: Array<[string, string]> = [
  ["core", "Core movements"],
  ["just-lift", "Just Lift"],
  ["apocalyptic-training", "Apocalyptic Training"],
  ["athletic-trials", "Athletic Trials"],
  ["arena", "Arena"],
];

function ruleText(r: CriterionRule, unit: string): string {
  const u = unit === "deg" ? "°" : ` ${unit}`;
  switch (r.kind) {
    case "at_least":
      return `≥ ${r.threshold}${u} (fault only below ${r.threshold - r.tolerance}${u})`;
    case "at_most":
      return `≤ ${r.threshold}${u}${r.thresholdFromInput ? " or the athlete's target" : ""} (fault only above ${r.threshold + r.tolerance}${u})`;
    case "near_target":
      return `within ±${r.tolerancePct}% of the athlete's \`${r.target}\` target`;
    case "share_percent":
      return "score = % of reps on the beat";
    case "consistency_band":
      return `% of reps within ±${r.bandPct}% of own median (≥ ${r.minReps} reps)`;
  }
}

function criterionRow(c: Criterion): string {
  const unit = (METRICS as Record<string, { unit: string }>)[c.metricId]?.unit ?? "";
  const src = c.evidence.length ? c.evidence.map((e) => `[${e}](VANTA_V2_EVIDENCE_INDEX.md#${e})`).join(", ") : "game rule";
  return `| \`${c.id}\` | ${esc(c.label)} | \`${c.metricId}\` (${c.level}) | ${esc(ruleText(c.rule, unit))} | ${c.weight} | ${Math.round(c.minConfidence * 100)}%${c.minSampleRateHz ? `, ≥ ${c.minSampleRateHz} Hz` : ""} | ${c.evidenceQuality.replace(/_/g, " ")} | ${src} |`;
}

export function renderScoringRegistryMarkdown(): string {
  const L: string[] = [];
  L.push("# Vanta V2 scoring registry");
  L.push("");
  L.push("_Generated from `src/lib/scoring-v2` by `scripts/generate-scoring-registry.mjs`. Don't edit by hand._");
  L.push("");
  L.push(`Scoring version \`${SCORING_V2_VERSION}\`, profile version \`${SCORING_PROFILE_VERSION}\`. Every V2 score records both, plus the measurement schema, engine and profile it was computed from. Arena keeps V2 results in their own comparable group because the scoring version is part of the comparable key.`);
  L.push("");
  L.push("## Rules");
  L.push("");
  L.push("- A criterion is scored only when its measurement exists at the required confidence, view and frame rate. An unavailable measurement is excluded, never counted as a failed criterion.");
  L.push("- A criterion fails only when the measured fault is larger than its tolerance. The tolerance is the larger of the criterion's stated tolerance and the measurement's own ± limit. Values inside the tolerance are flagged as within measurement error and aren't called strengths.");
  L.push("- Rep-level criteria score the percentage of reps that meet the rule; attempt-level criteria score 0 or 100.");
  L.push("- Objective and overall scores (0–100) are weighted means of the criteria that could be measured.");
  L.push("- If every criterion in an essential group is unavailable, the grade is withheld and the athlete is told what to record differently.");
  L.push(`- Confidence (0–100) is reported separately: mean landmark confidence of the scored criteria × (0.5 + 0.5 × share of graded weight measured), × 0.9 when the camera view is unknown. For a movement with measurements only, the same formula uses the reported measurements. High ≥ ${CONFIDENCE_LEVELS.high}, medium ≥ ${CONFIDENCE_LEVELS.medium}, low below. A low-confidence grade goes to coach review and isn't ranked in Arena until reviewed.`);
  L.push("- Coaching: up to 2 strengths, 1 primary correction (highest evidence quality, then weight, then lowest score), 1 next action. When the footage can't support a correction, the next action says what to record.");
  L.push("- Movements without published, video-measurable criteria report measurements and benchmarks with no technique grade (`measurements_only`).");
  L.push("- No injury-risk, medical or physiological claims, and no speed, strength, power, reaction or endurance values unless a validated method measured them.");
  L.push("");
  L.push("## Frozen game rules");
  L.push("");
  L.push("These are mechanics of Vanta's games, not claims about technique.");
  L.push("");
  L.push(`- Consistency: share of reps within ±${GAME_RULES.CONSISTENCY_BAND_PCT}% of the athlete's own median rep duration; needs ${GAME_RULES.CONSISTENCY_MIN_REPS} reps.`);
  L.push(`- Tempo: a phase meets the athlete's target within ±${GAME_RULES.TEMPO_TOLERANCE_PCT}% (or the frame-timing limit if larger). No target, no tempo score.`);
  L.push(`- Rhythm: share of reps whose bottom is within ±${GAME_RULES.BEAT_WINDOW_MS} ms of a beat. Needs beat times on the video's clock.`);
  L.push("- Velocity: unavailable until a validated bar tracker exists.");
  L.push("");
  L.push("## Mode results");
  L.push("");
  L.push("| Mode | What the result shows |");
  L.push("| --- | --- |");
  L.push("| Core | Score, confidence, biggest mechanical leak, primary cue, next action |");
  L.push("| Just Lift | Technique, tempo, rhythm and consistency as separate scores; velocity shown as not measured |");
  L.push("| Apocalyptic Training | Mission completion and difficulty objectives from the game, movement quality, consistency; labelled as game mechanics |");
  L.push("| Athletic Trials | Protocol benchmarks (estimates flagged by frame rate) and a technique score only where one exists |");
  L.push("| Vanta Trials | Improvement on the assigned correction: improved, no change within measurement error, regressed, or not measured |");
  L.push("| Arena: Perfect Rep | Ranked on the V2 technique score; low-confidence results wait for coach review |");
  L.push("| Arena: Flight | Ranked only on jump height from a connected jump mat or force plate; takeoff and landing technique shown separately |");
  L.push("| Arena: Launch | Ranked only on official time from connected timing gates; acceleration mechanics shown separately |");
  L.push("| Arena: React | Device-clock timing and false-start rule passed through unchanged |");
  L.push("| Arena: Beat Drop | Ranked on rhythm only |");
  L.push("| Arena: Just Lift | Ranked on the objective the player chose |");
  L.push("");
  for (const [mode, title] of MODES) {
    L.push(`## ${title}`);
    L.push("");
    for (const p of SCORING_PROFILES.filter((x) => x.mode === mode)) {
      L.push(`### ${p.label} (\`${p.id}\` v${p.version})`);
      L.push("");
      if (p.criteria.length) {
        L.push("| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |");
        L.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
        for (const c of p.criteria) L.push(criterionRow(c));
        L.push("");
      }
      L.push(`- Graded on: ${p.overallObjectives.length ? p.overallObjectives.join(", ") : "nothing (measurements only)"}.`);
      if (p.essential.length) L.push(`- Grade withheld unless one of these is measured: ${p.essential.map((g) => g.map((id) => `\`${id}\``).join(" or ")).join("; and ")}.`);
      if (p.benchmarks.length) L.push(`- Reported without a grade: ${p.benchmarks.map((b) => `${b.label}${b.minSampleRateHz ? ` (estimate below ${b.minSampleRateHz} Hz)` : ""}`).join(", ")}.`);
      for (const n of p.notGraded) L.push(`- Not graded: ${n}`);
      for (const c of p.criteria) {
        L.push(`- \`${c.id}\`: ${esc(c.limitations)}${c.contraindications ? ` ${esc(c.contraindications)}` : ""}`);
      }
      L.push("");
    }
  }
  return L.join("\n");
}

export function renderEvidenceIndexMarkdown(): string {
  const L: string[] = [];
  L.push("# Vanta V2 evidence index");
  L.push("");
  L.push("_Generated from `src/lib/scoring-v2/evidence.ts` by `scripts/generate-scoring-registry.mjs`. Don't edit by hand._");
  L.push("");
  L.push("Sources behind the V2 scoring profiles. \"Read\" says whether the full text was read or only the published abstract or listing; details a listing doesn't show are marked as not recorded.");
  L.push("");
  const usedBy = new Map<string, string[]>();
  for (const p of SCORING_PROFILES) for (const id of new Set([...p.evidence, ...p.criteria.flatMap((c) => c.evidence)])) usedBy.set(id, [...(usedBy.get(id) ?? []), p.id]);
  for (const e of EVIDENCE) {
    L.push(`<a id="${e.id}"></a>`);
    L.push(`## ${e.id}`);
    L.push("");
    L.push(`- **Source:** ${e.citation}`);
    L.push(`- **Link:** ${e.url}`);
    L.push(`- **Read:** ${e.readVia === "full_text" ? "full text" : "abstract or listing only"}`);
    L.push(`- **Population:** ${e.population}`);
    L.push(`- **Method:** ${e.method}`);
    L.push(`- **Camera needs:** ${e.camera}`);
    L.push(`- **Supports:** ${e.supports}`);
    L.push(`- **Limitations:** ${e.limitations}`);
    L.push(`- **Used by:** ${(usedBy.get(e.id) ?? []).map((x) => `\`${x}\``).join(", ") || "not cited by a profile"}`);
    L.push("");
  }
  if (EVIDENCE.length !== EVIDENCE_BY_ID.size) throw new Error("duplicate evidence ids");
  return L.join("\n");
}
