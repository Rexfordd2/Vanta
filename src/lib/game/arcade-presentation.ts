import type {
  TrainingGameCategory,
  TrainingGameChallenge,
  TrainingGameModeId,
} from "@/types/training-games";

export type ArcadeModeVisual = "rhythm" | "mission" | "benchmark";
export type ArcadeModeSignalTone = "stable" | "warning" | "verified";

export type ArcadeModePresentation = {
  visual: ArcadeModeVisual;
  eyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  statusLabel: string;
  statusTone: ArcadeModeSignalTone;
  purpose: {
    value: string;
    detail: string;
  };
  comparison: {
    value: string;
    detail: string;
  };
  challengeNoun: string;
  resultLabel: string;
  showAttributeFocus: boolean;
};

const ARCADE_MODE_PRESENTATION: Record<
  TrainingGameModeId,
  ArcadeModePresentation
> = {
  "just-lift": {
    visual: "rhythm",
    eyebrow: "Rhythm lane",
    heroTitle: "Just Lift",
    heroSubtitle:
      "Use rhythm and movement quality to make repeatable practice easier to feel.",
    statusLabel: "Rhythm",
    statusTone: "stable",
    purpose: {
      value: "Repeat",
      detail:
        "Build cleaner rhythm without changing the underlying movement evidence.",
    },
    comparison: {
      value: "Self",
      detail: "Compare the same challenge to your own reliable attempts.",
    },
    challengeNoun: "Set",
    resultLabel: "Practice result",
    showAttributeFocus: false,
  },
  "apocalyptic-training": {
    visual: "mission",
    eyebrow: "Mission lane",
    heroTitle: "Apocalyptic Training",
    heroSubtitle:
      "Add mission pressure to a movement task without changing Vanta's evidence rules.",
    statusLabel: "Mission",
    statusTone: "warning",
    purpose: {
      value: "Pressure",
      detail: "Use a themed mission to make repetition feel consequential.",
    },
    comparison: {
      value: "Self",
      detail: "Mission results stay personal and challenge-specific.",
    },
    challengeNoun: "Mission",
    resultLabel: "Mission result",
    showAttributeFocus: false,
  },
  "athletic-trials": {
    visual: "benchmark",
    eyebrow: "Benchmark lane",
    heroTitle: "Athletic Trials",
    heroSubtitle:
      "Benchmark one movement at a time and build a personal evidence trail across reliable attempts.",
    statusLabel: "Personal benchmark",
    statusTone: "verified",
    purpose: {
      value: "Benchmark",
      detail:
        "Track same-challenge progress instead of inventing a universal athleticism score.",
    },
    comparison: {
      value: "Self",
      detail: "Previous reliable attempts are the reference point.",
    },
    challengeNoun: "Trial",
    resultLabel: "Benchmark result",
    showAttributeFocus: true,
  },
};

export function getArcadeModePresentation(
  modeId: TrainingGameModeId
): ArcadeModePresentation {
  return ARCADE_MODE_PRESENTATION[modeId];
}

export function formatMovementProfileLabel(movementId: string): string {
  return movementId
    .split("-")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

export function formatArcadeCategoryLabel(
  category: TrainingGameCategory
): string {
  return category
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function getChallengeAttributeFocus(
  challenge: TrainingGameChallenge
): Array<{
  category: TrainingGameCategory;
  label: string;
  weightPercent: number;
}> {
  const weights = challenge.attributeWeights ?? {};
  return (Object.entries(weights) as Array<[TrainingGameCategory, number]>)
    .filter(([, weight]) => Number.isFinite(weight) && weight > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([category, weight]) => ({
      category,
      label: formatArcadeCategoryLabel(category),
      weightPercent: Math.round(weight * 100),
    }));
}
