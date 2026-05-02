import type { ExerciseTypeId } from "@/lib/analysis/exercises";

export type FeedbackSeverity = "low" | "medium" | "high";

export interface FormRule {
  id: string;
  issueTitle: string;
  severity: FeedbackSeverity;
  bodyRegion: string;
  explanation: string;
  correctionCue: string;
}

export const FORM_RULES: Record<ExerciseTypeId, FormRule[]> = {
  squat: [
    {
      id: "knee_valgus",
      issueTitle: "Knee collapse on descent",
      severity: "high",
      bodyRegion: "knees",
      explanation: "The knees drift inward under load, reducing alignment quality.",
      correctionCue: "Push knees out over mid-foot and keep pressure even through both feet.",
    },
    {
      id: "shallow_depth",
      issueTitle: "Depth is limited",
      severity: "medium",
      bodyRegion: "hips",
      explanation: "Hip travel stops early, limiting usable range of motion.",
      correctionCue: "Sit between the heels and finish each rep with controlled depth.",
    },
  ],
  deadlift: [
    {
      id: "rounded_back",
      issueTitle: "Back rounds under load",
      severity: "high",
      bodyRegion: "spine",
      explanation: "Lumbar position loses neutrality during the pull.",
      correctionCue: "Brace first, lock the ribs down, and drag the bar up your legs.",
    },
    {
      id: "bar_drift",
      issueTitle: "Bar drifts forward",
      severity: "medium",
      bodyRegion: "lats",
      explanation: "Bar path moves away from center, reducing force transfer.",
      correctionCue: "Squeeze lats and keep the bar close from floor to lockout.",
    },
  ],
  bench_press: [
    {
      id: "unstable_bar_path",
      issueTitle: "Bar path is inconsistent",
      severity: "medium",
      bodyRegion: "upper body",
      explanation: "The bar path wobbles, lowering control through the rep.",
      correctionCue: "Lower with control to the same touchpoint and press back to stacked wrists.",
    },
  ],
  push_up: [
    {
      id: "sagging_hips",
      issueTitle: "Midline control drops",
      severity: "medium",
      bodyRegion: "core",
      explanation: "Hips sag, reducing trunk stiffness and transfer.",
      correctionCue: "Lock ribs and glutes before each rep and move as one line.",
    },
  ],
  lunge: [
    {
      id: "weight_shift",
      issueTitle: "Uneven weight shift",
      severity: "medium",
      bodyRegion: "hips",
      explanation: "Load shifts side-to-side during descent and ascent.",
      correctionCue: "Drive through the front mid-foot and keep hips level.",
    },
  ],
  jump: [
    {
      id: "landing_collapse",
      issueTitle: "Landing knee collapse",
      severity: "high",
      bodyRegion: "knees",
      explanation: "Knees cave on landing, reducing safe force absorption.",
      correctionCue: "Land softly with knees tracking over toes and hold the stick.",
    },
  ],
  sprint: [
    {
      id: "overstriding",
      issueTitle: "Overstriding pattern",
      severity: "medium",
      bodyRegion: "lower body",
      explanation: "Foot strike reaches too far ahead, reducing propulsion.",
      correctionCue: "Strike under hips and push the ground back aggressively.",
    },
  ],
  shoulder_press: [
    {
      id: "forward_head",
      issueTitle: "Head drifts forward",
      severity: "low",
      bodyRegion: "neck",
      explanation: "Head position shifts to clear the bar path instead of torso alignment.",
      correctionCue: "Keep ribs stacked and move head through only after the bar passes the forehead.",
    },
  ],
  row: [
    {
      id: "shoulder_roll",
      issueTitle: "Shoulders roll forward",
      severity: "medium",
      bodyRegion: "upper back",
      explanation: "Shoulder position loses stability at end range.",
      correctionCue: "Set shoulder blades down and back before each pull.",
    },
  ],
  custom_other: [
    {
      id: "generic_control",
      issueTitle: "Control inconsistency",
      severity: "medium",
      bodyRegion: "full body",
      explanation: "Rep quality changes between phases and lowers movement consistency.",
      correctionCue: "Slow the setup, brace hard, and repeat the same rep shape each time.",
    },
  ],
};
