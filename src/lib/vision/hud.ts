/**
 * Mode readouts ("HUDs") drawn beside or under the video.
 *
 * Each line is a value the measurement, score or game actually produced at or before
 * this moment. A value that isn't available says so in words and is drawn gray.
 */

import type { ReactRoundOutcome } from "@/lib/arena/react-game";
import { summarizeReactAttempt } from "@/lib/arena/react-game";
import type { MeasurementRecord, MetricValue } from "@/lib/measurement/types";
import { assessCorrection, BENCHMARK_NOTE, GAME_MECHANICS_NOTE } from "@/lib/scoring-v2/modes";
import type { BenchmarkResult, ObjectiveId, V2ScoreResult } from "@/lib/scoring-v2/types";
import { elapsedFromOnset, eventsAt, eventText, repStateAt, velocityReadings, type Deviation } from "./record-layers";
import { criterionStatus, type VisionStatus } from "./status";

export type HudMode =
  | "core"
  | "just-lift"
  | "apocalyptic"
  | "athletic-trials"
  | "perfect-rep"
  | "flight"
  | "launch"
  | "react"
  | "beat-drop"
  | "vanta-trials";

export const HUD_MODE_LABELS: Record<HudMode, string> = {
  core: "Core",
  "just-lift": "Just Lift",
  apocalyptic: "Apocalyptic",
  "athletic-trials": "Athletic Trials",
  "perfect-rep": "Perfect Rep",
  flight: "Flight",
  launch: "Launch",
  react: "React",
  "beat-drop": "Beat Drop",
  "vanta-trials": "Vanta Trials",
};

/** React is a tap game on the phone's clock: no camera skeleton is drawn for it. */
export function hudShowsPose(mode: HudMode): boolean {
  return mode !== "react";
}

export interface HudLine {
  label: string;
  value: string;
  status?: VisionStatus;
}

export interface HudModel {
  mode: HudMode;
  title: string;
  lines: HudLine[];
  footnote?: string;
}

export interface HudInput {
  mode: HudMode;
  tMs: number;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
  deviations: readonly Deviation[];
  /** Just Lift: which objective score to show. */
  objective?: ObjectiveId;
  /** Apocalyptic: mission state reported by the game, never from pose. */
  mission?: { completed: boolean | null; objectivesMet?: number | null; objectivesTotal?: number | null; timeLimitMs?: number | null };
  /** Beat Drop: beat times on the video's clock. */
  beats?: readonly number[];
  /** React: rounds from the game's own timing system. */
  reactRounds?: readonly ReactRoundOutcome[];
  /** Athletic Trials: the athlete's prior attempt at the same protocol and version. */
  priorBenchmarks?: { label: string; benchmarks: readonly BenchmarkResult[]; scoringVersion: string } | null;
  /** Vanta Trials: the correction being retried and the attempt it was assigned on. */
  correction?: { criterionId: string; before: V2ScoreResult } | null;
}

const NOT_MEASURED: VisionStatus = "unavailable";

function scoreLine(score: V2ScoreResult | null): HudLine {
  if (!score) return { label: "Score", value: "Not available", status: NOT_MEASURED };
  if (score.status === "scored") return { label: "Score", value: `${score.overall}/100 · ${score.confidence.level} confidence` };
  if (score.status === "review") return { label: "Score", value: `${score.overall}/100 · coach review`, status: "attention" };
  if (score.status === "withheld") return { label: "Score", value: "Withheld: a required check couldn't be measured", status: NOT_MEASURED };
  return { label: "Score", value: "Measurements only, no grade for this movement", status: NOT_MEASURED };
}

function objectiveLine(score: V2ScoreResult | null, id: ObjectiveId, label: string): HudLine {
  const o = score?.objectives.find((x) => x.id === id);
  if (!o || o.score == null) return { label, value: o?.unavailableReason ? `Not measured: ${o.unavailableReason}` : "Not measured", status: NOT_MEASURED };
  return { label, value: `${Math.round(o.score)}/100` };
}

function repMetric(record: MeasurementRecord | null, repIdx: number, id: string): MetricValue | undefined {
  return record?.reps[repIdx]?.metrics.find((m) => m.metricId === id && m.status === "measured" && m.value != null);
}

function attemptMetric(record: MeasurementRecord | null, id: string): MetricValue | undefined {
  return record?.attemptMetrics.find((m) => m.metricId === id && m.status === "measured" && m.value != null);
}

function fmtS(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

function phaseLine(input: HudInput): HudLine {
  const rs = repStateAt(input.record, input.tMs);
  return { label: "Phase", value: rs.phase ? `${rs.phase.label}${rs.current ? ` · rep ${rs.current}` : ""}` : rs.current ? `Rep ${rs.current}` : "Between reps" };
}

function repLine(input: HudInput): HudLine {
  const rs = repStateAt(input.record, input.tMs);
  if (!input.record || rs.total === 0) return { label: "Reps", value: "No complete reps detected", status: NOT_MEASURED };
  return { label: "Reps", value: `${rs.completed} of ${rs.total}${rs.current ? ` · rep ${rs.current} in progress` : ""}` };
}

/** The rep in progress, else the last finished one: what the tempo/ROM line describes. */
function focusRep(input: HudInput): number | null {
  const rs = repStateAt(input.record, input.tMs);
  if (rs.current) return rs.current - 1;
  return rs.completed > 0 ? rs.completed - 1 : null;
}

function eventLines(input: HudInput): HudLine[] {
  return eventsAt(input.record, input.tMs).map((e) => ({ label: "Event", value: eventText(e), status: e.estimate ? ("attention" as const) : undefined }));
}

function nearestBeatOffset(t: number, beats: readonly number[]): number | null {
  if (!beats.length) return null;
  let best = beats[0];
  for (const b of beats) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
  return t - best;
}

export function buildHud(input: HudInput): HudModel {
  const { mode, record, score, tMs } = input;
  const title = HUD_MODE_LABELS[mode];
  switch (mode) {
    case "core": {
      const pc = score?.coaching.primaryCorrection ?? null;
      const crit = pc ? score?.criteria.find((c) => c.criterionId === pc.criterionId) : null;
      return {
        mode,
        title,
        lines: [
          scoreLine(score),
          phaseLine(input),
          pc
            ? { label: "Primary leak", value: pc.label, status: crit ? criterionStatus(crit, { isPrimaryCorrection: true }) : "attention" }
            : { label: "Primary leak", value: score && (score.status === "scored" || score.status === "review") ? "None found" : "Not judged", status: score && score.status === "scored" ? "within" : NOT_MEASURED },
          { label: "Cue", value: pc?.cue ?? score?.coaching.nextAction ?? "No cue yet" },
          ...eventLines(input),
        ],
      };
    }
    case "just-lift": {
      const rep = focusRep(input);
      const ecc = rep == null ? undefined : repMetric(record, rep, "eccentric_s");
      const con = rep == null ? undefined : repMetric(record, rep, "concentric_s");
      const rom = rep == null ? undefined : repMetric(record, rep, "rep_rom_deg");
      const objective = input.objective ?? "technique";
      const objectiveLabel = objective.charAt(0).toUpperCase() + objective.slice(1);
      return {
        mode,
        title,
        lines: [
          repLine(input),
          ecc || con
            ? { label: "Tempo", value: `${ecc ? `${ecc.value!.toFixed(1)} s down` : "down not measured"} · ${con ? `${con.value!.toFixed(1)} s up` : "up not measured"}${rep != null ? ` (rep ${rep + 1})` : ""}` }
            : { label: "Tempo", value: "Not measured yet", status: NOT_MEASURED },
          objectiveLine(score, objective, objectiveLabel),
          rom ? { label: "Range of motion", value: `${Math.round(rom.value!)}° (rep ${rep! + 1})` } : { label: "Range of motion", value: "Not measured", status: NOT_MEASURED },
          { label: "Bar speed", value: "Not measured: needs a validated bar tracker", status: NOT_MEASURED },
        ],
      };
    }
    case "apocalyptic": {
      const m = input.mission;
      const elapsed = elapsedFromOnset(record, tMs);
      const remaining = m?.timeLimitMs != null && elapsed != null ? Math.max(0, m.timeLimitMs - elapsed) : null;
      const rs = repStateAt(record, tMs);
      return {
        mode,
        title,
        lines: [
          m && m.objectivesTotal
            ? { label: "Mission", value: `${m.objectivesMet ?? 0} of ${m.objectivesTotal} objectives${m.completed ? " · complete" : ""}` }
            : { label: "Mission", value: "Progress not reported by the game", status: NOT_MEASURED },
          remaining != null ? { label: "Time left", value: fmtS(remaining) } : { label: "Time left", value: "No time limit reported", status: NOT_MEASURED },
          { label: "Reps", value: record ? `${rs.completed} completed` : "Not measured", status: record ? undefined : NOT_MEASURED },
          objectiveLine(score, "consistency", "Consistency"),
          ...eventLines(input),
        ],
        footnote: GAME_MECHANICS_NOTE,
      };
    }
    case "athletic-trials": {
      const prior = input.priorBenchmarks;
      const comparable = prior && score && prior.scoringVersion === score.scoringVersion ? prior : null;
      const lines: HudLine[] = (score?.benchmarks ?? []).map((b) => {
        if (b.value == null) return { label: b.label, value: b.unavailableDetail ?? "Not measured", status: NOT_MEASURED };
        const unit = b.unit === "ms" ? " ms" : b.unit === "s" ? " s" : b.unit ? ` ${b.unit}` : "";
        const before = comparable?.benchmarks.find((x) => x.metricId === b.metricId && x.value != null && x.unit === b.unit);
        const delta = before && before.value != null ? ` · ${b.value - before.value >= 0 ? "+" : ""}${Math.round((b.value - before.value) * 100) / 100}${unit} vs ${comparable!.label}` : "";
        return { label: b.label, value: `${Math.round(b.value * 100) / 100}${unit}${b.estimate ? " (video estimate)" : ""}${delta}`, status: b.estimate ? ("attention" as const) : undefined };
      });
      if (!lines.length) lines.push({ label: "Benchmarks", value: "None measured", status: NOT_MEASURED });
      if (prior && !comparable) lines.push({ label: "Comparison", value: "Prior attempt used a different version, not compared", status: NOT_MEASURED });
      return { mode, title, lines: [...lines, ...eventLines(input)], footnote: BENCHMARK_NOTE };
    }
    case "perfect-rep": {
      const rep = focusRep(input);
      const forRep = input.deviations.filter((d) => rep != null && d.repNumber === rep + 1);
      const lines: HudLine[] = forRep.length
        ? forRep.map((d) => ({ label: d.label, value: d.text.replace(`${d.label}: `, ""), status: d.status }))
        : [{ label: "Criteria", value: rep == null ? "Waiting for the first rep" : "No criteria measured on this rep", status: NOT_MEASURED }];
      const off = forRep.filter((d) => d.status === "outside");
      return {
        mode,
        title,
        lines: [repLine(input), ...lines, { label: "Deviation", value: off.length ? off.map((d) => d.label).join(", ") : rep == null ? "—" : "None outside target on this rep", status: off.length ? "outside" : undefined }],
      };
    }
    case "flight": {
      const ev = (k: string) => record?.events.find((e) => e.kind === k) ?? null;
      const take = ev("takeoff");
      const land = ev("landing");
      const stab = ev("stabilized");
      const phase = !take ? "Not detected" : tMs < take.timestampMs ? "Preparation" : !land || tMs < land.timestampMs ? "Flight" : !stab || tMs < stab.timestampMs ? "Landing" : "Stable";
      const ft = record?.reps.flatMap((r) => r.metrics).find((m) => m.metricId === "flight_time_s" && m.status === "measured" && m.value != null && land != null && land.timestampMs <= tMs);
      return {
        mode,
        title,
        lines: [
          { label: "Phase", value: phase, status: take ? undefined : NOT_MEASURED },
          take ? { label: "Takeoff", value: `${fmtS(take.timestampMs)} ±${Math.round(take.uncertaintyMs)} ms` } : { label: "Takeoff", value: "Not detected", status: NOT_MEASURED },
          land ? { label: "Landing", value: `${fmtS(land.timestampMs)} ±${Math.round(land.uncertaintyMs)} ms` } : { label: "Landing", value: "Not detected", status: NOT_MEASURED },
          ft ? { label: "Time in the air", value: `${ft.value!.toFixed(3)} s${ft.uncertainty ? ` ±${ft.uncertainty.plusMinus.toFixed(3)}` : ""}` } : { label: "Time in the air", value: land && land.timestampMs > tMs ? "After landing" : "Not measured", status: NOT_MEASURED },
          { label: "Jump height", value: "Needs a jump mat or force plate", status: NOT_MEASURED },
        ],
      };
    }
    case "launch": {
      const contacts = record?.events.filter((e) => e.kind === "foot_contact_start" && e.timestampMs <= tMs).length ?? 0;
      const onset = record?.events.find((e) => e.kind === "movement_onset");
      const since = elapsedFromOnset(record, tMs);
      const vel = velocityReadings(record);
      return {
        mode,
        title,
        lines: [
          onset ? { label: "Phase", value: since == null ? "Set" : contacts <= 1 ? "First step" : "Acceleration" } : { label: "Phase", value: "Start not detected", status: NOT_MEASURED },
          since != null ? { label: "Since first movement", value: fmtS(since) } : { label: "Since first movement", value: "—" },
          { label: "Foot contacts", value: record ? `${contacts} (estimated from foot position)` : "Not measured", status: record ? "attention" : NOT_MEASURED },
          ...vel.map((v) => ({ label: v.label, value: v.text, status: v.calibrated ? undefined : ("attention" as const) })),
          { label: "Official time", value: "Needs connected timing gates", status: NOT_MEASURED },
        ],
      };
    }
    case "react": {
      const rounds = input.reactRounds ?? [];
      if (!rounds.length) return { mode, title, lines: [{ label: "Rounds", value: "No rounds recorded", status: NOT_MEASURED }] };
      const s = summarizeReactAttempt(rounds);
      return {
        mode,
        title,
        lines: [
          ...rounds.map((r, i) =>
            r.status === "valid"
              ? { label: `Round ${i + 1}`, value: `Light after ${fmtS(r.delayMs)} · tap ${Math.round(r.reactionMs)} ms` }
              : { label: `Round ${i + 1}`, value: `Light after ${fmtS(r.delayMs)} · false start`, status: "outside" as const }
          ),
          s.medianMs != null ? { label: "Median", value: `${s.medianMs} ms` } : { label: "Median", value: "Not enough valid rounds", status: NOT_MEASURED },
        ],
        footnote: "Timed by the phone's game clock. No camera skeleton is used for React.",
      };
    }
    case "beat-drop": {
      const beats = input.beats ?? [];
      const bottoms = (record?.events ?? []).filter((e) => e.kind === "rep_bottom" && e.timestampMs <= tMs);
      const last = bottoms[bottoms.length - 1];
      const off = last ? nearestBeatOffset(last.timestampMs, beats) : null;
      const onTime = attemptMetric(record, "beats_on_time_pct");
      const nextBeat = beats.find((b) => b >= tMs);
      return {
        mode,
        title,
        lines: [
          beats.length ? { label: "Next beat", value: nextBeat != null ? `in ${Math.round(nextBeat - tMs)} ms` : "Track ended" } : { label: "Beats", value: "No beat times on the video's clock", status: NOT_MEASURED },
          repLine(input),
          off != null
            ? { label: "Last rep vs beat", value: `${off >= 0 ? "+" : ""}${Math.round(off)} ms ±${Math.round(last!.uncertaintyMs)}`, status: Math.abs(off) <= 100 ? "within" : "outside" }
            : { label: "Last rep vs beat", value: "Not measured", status: NOT_MEASURED },
          onTime ? { label: "On beat", value: `${Math.round(onTime.value!)}% of reps` } : { label: "On beat", value: "Not measured", status: NOT_MEASURED },
        ],
      };
    }
    case "vanta-trials": {
      const c = input.correction;
      if (!c || !score) return { mode, title, lines: [{ label: "Correction", value: "No correction assigned", status: NOT_MEASURED }] };
      const crit = score.criteria.find((x) => x.criterionId === c.criterionId);
      const a = assessCorrection(c.before, score, c.criterionId);
      const status: VisionStatus = a.outcome === "improved" ? "within" : a.outcome === "regressed" ? "outside" : a.outcome === "no_change_within_error" ? "attention" : NOT_MEASURED;
      return {
        mode,
        title,
        lines: [
          { label: "Correction", value: crit?.label ?? c.criterionId },
          { label: "Before", value: a.before.status === "unavailable" ? "Not measured" : `${a.before.status === "met" ? "Met" : "Not met"}${a.before.mean != null ? ` · ${a.before.mean}` : ""}` },
          { label: "This retry", value: a.after.status === "unavailable" ? "Not measured" : `${a.after.status === "met" ? "Met" : "Not met"}${a.after.mean != null ? ` · ${a.after.mean}` : ""}`, status: crit ? criterionStatus(crit) : NOT_MEASURED },
          { label: "Result", value: a.detail, status },
        ],
      };
    }
  }
}

/** Mode from a game slug / mode id used elsewhere in the app. */
export function hudModeFor(ctx: { gameModeId?: string | null; arenaGame?: string | null; vantaTrials?: boolean }): HudMode {
  if (ctx.vantaTrials) return "vanta-trials";
  const g = ctx.arenaGame ?? "";
  if (g.startsWith("perfect-rep")) return "perfect-rep";
  if (g.startsWith("flight")) return "flight";
  if (g.startsWith("launch")) return "launch";
  if (g.startsWith("react")) return "react";
  if (g.startsWith("beat-drop")) return "beat-drop";
  if (ctx.gameModeId === "just-lift" || g.startsWith("just-lift")) return "just-lift";
  if (ctx.gameModeId === "apocalyptic-training") return "apocalyptic";
  if (ctx.gameModeId === "athletic-trials") return "athletic-trials";
  return "core";
}
