export type CoachingNote = {
  summary: string;
  topPriority: string;
  coachingCues: string[];
  nextSessionFocus: string;
  caution?: string | null;
  generatedFrom: {
    exerciseType?: string | null;
    movementScore?: number | null;
    topIssue?: string | null;
    velocitySource?: string | null;
    hasLoad?: boolean;
    hasHistory?: boolean;
  };
};
