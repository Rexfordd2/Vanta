import type { AnalysisCameraAngle } from "@/types/analysis";

export const GRADE_CAMERA_OPTIONS: Array<{ id: AnalysisCameraAngle; label: string }> = [
  { id: "front", label: "Front" },
  { id: "side", label: "Side" },
  { id: "rear_45", label: "45°" },
  { id: "rear", label: "Rear" },
];

export const GRADE_METRICS = [
  "Form",
  "Rhythm / tempo (when BPM is active)",
  "Range of motion",
  "Control / consistency",
  "Velocity / power (when available)",
] as const;

export const PENDING_GAME_ATTEMPT_STORAGE_KEY = "vanta:pendingGameAttemptId";
