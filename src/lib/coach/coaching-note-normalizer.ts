import {
  generateCoachingNote,
  type CoachingHistorySummary,
  type CoachingNoteInput,
} from "@/lib/coach/coaching-note-generator";
import type { CoachingNote } from "@/lib/coach/coaching-note-types";

type NormalizationInput = CoachingNoteInput & {
  persisted?: unknown;
  previousHistorySummary?: CoachingHistorySummary | null;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parsePersistedNote(value: unknown): CoachingNote | null {
  if (!isObject(value)) return null;
  const cues = Array.isArray(value.coachingCues)
    ? value.coachingCues.filter((entry): entry is string => typeof entry === "string")
    : [];
  if (
    typeof value.summary !== "string" ||
    typeof value.topPriority !== "string" ||
    typeof value.nextSessionFocus !== "string" ||
    cues.length === 0
  ) {
    return null;
  }

  const generatedFrom = isObject(value.generatedFrom) ? value.generatedFrom : {};
  return {
    summary: value.summary,
    topPriority: value.topPriority,
    coachingCues: cues,
    nextSessionFocus: value.nextSessionFocus,
    caution:
      typeof value.caution === "string" || value.caution == null
        ? (value.caution as string | null | undefined)
        : null,
    generatedFrom: {
      exerciseType:
        typeof generatedFrom.exerciseType === "string" || generatedFrom.exerciseType == null
          ? (generatedFrom.exerciseType as string | null | undefined)
          : null,
      movementScore:
        typeof generatedFrom.movementScore === "number" ? generatedFrom.movementScore : null,
      topIssue:
        typeof generatedFrom.topIssue === "string" || generatedFrom.topIssue == null
          ? (generatedFrom.topIssue as string | null | undefined)
          : null,
      velocitySource:
        typeof generatedFrom.velocitySource === "string" || generatedFrom.velocitySource == null
          ? (generatedFrom.velocitySource as string | null | undefined)
          : null,
      hasLoad: Boolean(generatedFrom.hasLoad),
      hasHistory: Boolean(generatedFrom.hasHistory),
    },
  };
}

export function normalizeCoachingNote(input: NormalizationInput): CoachingNote {
  const persisted = parsePersistedNote(input.persisted);
  if (persisted) {
    return persisted;
  }
  return generateCoachingNote(input);
}
