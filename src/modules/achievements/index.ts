import type { Achievement } from "@/types/achievements";

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: "achievement-correction-applied",
    code: "correction-applied",
    title: "Correction Applied",
    description: "Move a retry rep forward with a real score gain.",
    unlocked: false,
  },
  {
    id: "achievement-new-standard",
    code: "new-standard",
    title: "New Standard",
    description: "Set a new movement best during a Just Lift session.",
    unlocked: false,
  },
  {
    id: "achievement-trial-cleared",
    code: "trial-cleared",
    title: "Trial Cleared",
    description: "Reach the trial standard for a phase-1 movement.",
    unlocked: false,
  },
  {
    id: "achievement-coach-validated",
    code: "coach-validated",
    title: "Coach Validated",
    description: "Earn coach validation on a scored rep.",
    unlocked: false,
  },
];
