/** Renders docs/VANTA_V2_MEASUREMENT_REGISTRY.md from the registry and metric catalog. */

import { METRICS, NEVER_INFERRED, type MetricSpec } from "./catalog";
import { ARENA_PROFILE_MAP, MEASUREMENT_PROFILES, PROFILE_VERSION } from "./profiles";
import { AIRBORNE, CONTACT, GROUND_WINDOW_MS, JUMP, ONSET, SETTLE, STOP, TURN } from "./events";
import { PHASE_BAND_SHARE } from "./cycles";
import { MIN_REFERENCE_PX, ATHLETE_HEIGHT_RELATIVE_UNCERTAINTY, SHOULDER_TO_ANKLE_SHARE_OF_STATURE } from "./calibration";
import { MIN_VELOCITY_FOR_LOSS } from "./metric";
import { GAP_FACTOR } from "./context";
import { MEASUREMENT_ENGINE_VERSION, MEASUREMENT_SCHEMA_VERSION } from "./types";

const GROUPS: Array<[string, string]> = [
  ["core", "Core movements"],
  ["just_lift", "Just Lift"],
  ["apocalyptic", "Apocalyptic Training"],
  ["trials", "Athletic Trials"],
  ["arena", "Arena"],
];

const esc = (s: string) => s.replace(/\|/g, "\\|");

function metricRow(m: MetricSpec): string {
  const notes = [m.views ? `${m.views.join("/")} view` : "", m.needs ? `needs ${m.needs.replace(/_/g, " ")}` : "", m.scalable ? "metres when calibrated" : "", m.estimate ? "estimate" : ""].filter(Boolean).join("; ");
  return `| \`${m.id}\` | ${esc(m.label)} | ${m.unit} | ${m.level} | ${esc(m.method)} | ${esc(notes)} |`;
}

export function renderRegistryMarkdown(): string {
  const L: string[] = [];
  L.push("# Vanta V2 measurement registry");
  L.push("");
  L.push("<!-- Generated from src/lib/measurement by scripts/generate-measurement-registry.mjs. Do not edit by hand. -->");
  L.push("");
  L.push(`Schema \`${MEASUREMENT_SCHEMA_VERSION}\`, engine \`${MEASUREMENT_ENGINE_VERSION}\`, profiles v${PROFILE_VERSION}. Behind the \`v2MotionCapture\` development flag. V1 scoring is unchanged.`);
  L.push("");
  L.push("## Rules every profile follows");
  L.push("");
  L.push("- Numbers come from captured landmarks and their real frame timestamps by fixed formulas. No language model estimates any angle, distance, time or speed.");
  L.push("- Only tracked frames with the whole body in the picture are used. Partial frames are counted and left out.");
  L.push("- Angles and distances are computed in display pixels, so portrait clips aren't stretched. (V1 computes angles on normalized coordinates, which reads a true 45° lean as about 61° on a 9:16 clip.)");
  L.push(`- A series is split wherever two frames are more than ${GAP_FACTOR}× the median frame interval apart. Nothing is smoothed, differentiated or interpolated across a split.`);
  L.push("- An event between two frames is placed midway, with ± half their spacing as its timing uncertainty. Durations carry the sum of both ends.");
  L.push("- Without a calibration, distances are in body lengths (bl): the athlete's shoulder→hip→knee→ankle length in the same clip, median over frames. Speeds are in bl/s.");
  L.push("- A metric that can't be measured is recorded as abstained, with a reason, never given a value.");
  L.push(`- Never inferred from pose: ${NEVER_INFERRED.join(", ")}. No metric id may contain these words.`);
  L.push("- Reaction time needs a verified stimulus timestamp on the video's clock. Rhythm needs beat timestamps on the video's clock; a nominal BPM doesn't establish alignment.");
  L.push("- Jump height and power need a validated method (force plate, jump mat or validated camera setup). Flight time is reported instead.");
  L.push("- Bar speed needs a validated bar tracker, and is only listed when requested. It is never inferred from wrists.");
  L.push("");
  L.push("## Calibration");
  L.push("");
  L.push("| Method | Result | Conditions |");
  L.push("| --- | --- | --- |");
  L.push("| none | uncalibrated | Body-length units. |");
  L.push(`| reference_object | calibrated | In the movement plane; at least ${MIN_REFERENCE_PX} px on screen. ±2 px relative error recorded. |`);
  L.push(`| distance_markers | calibrated | At least two, in the movement plane, at least ${MIN_REFERENCE_PX} px apart, fitting one straight-line scale within 5%. |`);
  L.push(`| athlete_height | approximate (±${Math.round(ATHLETE_HEIGHT_RELATIVE_UNCERTAINTY * 100)}%) | Side view only. Shoulder→ankle taken as ${SHOULDER_TO_ANKLE_SHARE_OF_STATURE} × stature. Never a precise distance across perspective or depth. |`);
  L.push("| camera_calibration | failed | Not supported in this build. |");
  L.push("");
  L.push("## Detector thresholds");
  L.push("");
  L.push("Engineering defaults, pending the labeled-clip validation in docs/VANTA_CV_VALIDATION_MATRIX.md.");
  L.push("");
  L.push(`- Reps: zigzag with a per-profile hysteresis on the tracked point's height; phase bands at ${PHASE_BAND_SHARE * 100}% of each rep's travel.`);
  L.push(`- Onset: the hip (five-sample running median) leaves a still hold of ${ONSET.baselineMs} ms (at least ${ONSET.minBaselineSamples} samples, up to ${ONSET.maxBaselineMs} ms where sampling is coarse; still band 3× the hold's median wobble, ${ONSET.stillBl * 1.5}–${ONSET.maxStillBandBl} bl; the hold's halves within ${ONSET.stillBl * 1.5} bl), moves past ${ONSET.clearBl} bl (or the band plus ${ONSET.moveBl} bl) for ${ONSET.persistSamples} more frames, reaches ${ONSET.departBl} bl within ${ONSET.departWithinMs} ms and doesn't return within ${ONSET.returnBl} bl in ${ONSET.noReturnMs} ms, so a rise to "set" or a brief tracking jump isn't a start. Measured from the latest still hold before the move and placed after its last still frame. Not timed when the raw hip jumps more than ${ONSET.swapJumpBl} bl between frames twice in the ${ONSET.swapWindowMs} ms around the start (tracking switching between people).`);
  L.push(`- Foot contacts (estimates): lowest foot point within ${CONTACT.groundBandBl} bl of that foot's ground level (90th percentile) and under ${CONTACT.maxFootSpeedBlPerS} bl/s sideways, for ${CONTACT.minSamples}+ frames. Needs ${CONTACT.minRateHz} Hz and a fixed camera.`);
  L.push(`- Airborne: every visible foot more than ${AIRBORNE.liftBl} bl above standing foot level for ${AIRBORNE.minSamples}+ frames; standing level taken from the lower foot within ±${GROUND_WINDOW_MS} ms, so a low or tilted camera doesn't turn standing into flight; boundaries moved out while the feet are still coming down, to the last frames within ${AIRBORNE.nearGroundBl} bl of the ground; halves of one flight split by a hole of up to ${AIRBORNE.bridgeMs} ms are joined.`);
  L.push(`- Jump or landing: an airborne span with the takeoff and the touchdown both seen at least ${JUMP.minFlightMs} ms of flight, and the hip rising at least ${JUMP.minHipRiseBl} bl above its takeoff and landing heights. Shorter spans count only as running flight time.`);
  L.push(`- Settled: hip speed under ${SETTLE.maxSpeedBlPerS} bl/s for ${SETTLE.holdMs} ms.`);
  L.push(`- Direction change: horizontal hip speed reverses with each side above ${TURN.moveSpeedBlPerS} bl/s; turn time between crossings of ${TURN.halfPeakShare * 100}% of the approach and exit peaks.`);
  L.push(`- Stop: hip speed under ${STOP.maxSpeedBlPerS} bl/s for ${STOP.holdMs} ms after the peak.`);
  L.push(`- Velocity loss: 100 × (first − last) ÷ first; rejected when the first value is missing, negative or under ${MIN_VELOCITY_FOR_LOSS}.`);
  L.push("");
  for (const [g, title] of GROUPS) {
    const ps = MEASUREMENT_PROFILES.filter((p) => p.group === g);
    if (!ps.length) continue;
    L.push(`## ${title}`);
    L.push("");
    for (const p of ps) {
      L.push(`### ${p.label} (\`${p.id}\`)`);
      L.push("");
      L.push(`- Family: ${p.family}. Challenges: ${p.challengeIds.length ? p.challengeIds.map((c) => `\`${c}\``).join(", ") : "none (core or Arena)"}.`);
      L.push(`- V1 movement id kept: ${p.legacyMovementId ? `\`${p.legacyMovementId}\`` : "none"}. Capture profile: ${p.captureProfileId ? `\`${p.captureProfileId}\`` : "none"}.`);
      L.push(`- Camera: ${p.supportedViews.length ? `${p.supportedViews.join(", ")} (best: ${p.preferredView})` : "not camera-based"}. Minimum rate: ${p.minSampleRateHz} Hz. Calibration: ${p.calibration.replace(/_/g, " ")}.`);
      if (p.requiredLandmarks.length) L.push(`- Landmarks: ${p.requiredLandmarks.join(", ")} (\`side_\` = better-seen side).`);
      if (p.equipment.length) L.push(`- Equipment: ${p.equipment.map((e) => `${e.kind}, not tracked. ${e.note}`).join(" ")}`);
      L.push(`- Start: ${p.startCondition} End: ${p.endCondition}`);
      L.push(`- Segmentation: ${p.segmentation}`);
      if (p.cyclic) L.push(`- Tracked point: ${p.cyclic.point} centre; hysteresis ${p.cyclic.hysteresisBl} bl${p.cyclic.joint ? `; joint angle ${p.cyclic.joint.join("–")}` : ""}.`);
      if (p.optionalInputs.length || p.requiredInputs.length) L.push(`- Inputs: ${[...p.requiredInputs.map((i) => `${i} (needed)`), ...p.optionalInputs.map((i) => `${i} (optional)`)].join(", ")}.`);
      L.push(`- Confidence: at least ${p.confidence.minFramesUsed} whole-body frames; per-metric confidence is the share of needed observations present and visible.`);
      L.push(`- Abstains when: ${p.abstainWhen.join("; ")}.`);
      if (p.exerciseUnspecified) L.push("- The exercise isn't specified, so cycles are counted but not judged as reps.");
      if (p.notInferred.length) L.push(`- Never inferred: ${p.notInferred.join(", ").toLowerCase()}.`);
      L.push(`- Metrics: ${p.metrics.length ? p.metrics.map((m) => `\`${m}\``).join(", ") : "none from video"}.`);
      L.push("");
    }
  }
  L.push("## Arena mapping");
  L.push("");
  L.push("| Game option | Profile | Notes |");
  L.push("| --- | --- | --- |");
  for (const [k, v] of Object.entries(ARENA_PROFILE_MAP)) {
    const note = v.profileId === "by_challenge" ? "Each Just Lift challenge uses its own profile." : v.rhythm ? "Rhythm needs beat timestamps synced to the video." : k.startsWith("react") ? "Device clock kept; video never times React." : "";
    L.push(`| \`${k}\` | ${v.profileId === "by_challenge" ? "per challenge" : `\`${v.profileId}\``} | ${note} |`);
  }
  L.push("");
  L.push("## Metric catalog");
  L.push("");
  L.push("| Id | Label | Base unit | Level | Formula | Notes |");
  L.push("| --- | --- | --- | --- | --- | --- |");
  for (const m of Object.values(METRICS) as MetricSpec[]) L.push(metricRow(m));
  L.push("");
  return L.join("\n");
}
