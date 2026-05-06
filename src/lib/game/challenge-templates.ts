export type ChallengeTemplate = {
  id: string;
  slug: string;
  name: string;
  exerciseType: string;
  targetBpm: number;
  movementPattern: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  goal: string;
  primaryCue: string;
  durationHint: string;
  scoringMode: "rhythm";
  isActive: boolean;
};

export const CHALLENGE_TEMPLATES: ChallengeTemplate[] = [
  {
    id: "challenge-tempo-squat",
    slug: "tempo-squat",
    name: "Tempo Squat",
    exerciseType: "squat",
    targetBpm: 60,
    movementPattern: "squat",
    description: "Control the drop. Own the rise.",
    difficulty: "beginner",
    goal: "Lock in repeatable squat tempo at 60 BPM with clean transitions.",
    primaryCue: "Brace before descent and stand with intent.",
    durationHint: "4-6 reps",
    scoringMode: "rhythm",
    isActive: true,
  },
  {
    id: "challenge-push-up-rhythm",
    slug: "push-up-rhythm",
    name: "Push-Up Rhythm",
    exerciseType: "push_up",
    targetBpm: 50,
    movementPattern: "push_up",
    description: "Stay smooth from top to floor.",
    difficulty: "beginner",
    goal: "Keep push-up cadence steady without rushing lockout.",
    primaryCue: "Own each rep from plank to floor and back.",
    durationHint: "5-8 reps",
    scoringMode: "rhythm",
    isActive: true,
  },
  {
    id: "challenge-lunge-control",
    slug: "lunge-control",
    name: "Lunge Control",
    exerciseType: "lunge",
    targetBpm: 50,
    movementPattern: "lunge",
    description: "Hold your line under pressure.",
    difficulty: "intermediate",
    goal: "Match split-stance reps to beat while staying balanced.",
    primaryCue: "Stack knee over mid-foot and reset before switching.",
    durationHint: "4-6 reps per side",
    scoringMode: "rhythm",
    isActive: true,
  },
  {
    id: "challenge-jump-timing",
    slug: "jump-timing",
    name: "Jump Timing",
    exerciseType: "jump",
    targetBpm: 70,
    movementPattern: "jump",
    description: "Explode and land with intent.",
    difficulty: "intermediate",
    goal: "Sync jump timing at pace and keep stable landings.",
    primaryCue: "Attack takeoff, absorb quietly, and reset fast.",
    durationHint: "5-7 jumps",
    scoringMode: "rhythm",
    isActive: true,
  },
  {
    id: "challenge-deadlift-tempo",
    slug: "deadlift-tempo",
    name: "Deadlift Tempo",
    exerciseType: "deadlift",
    targetBpm: 40,
    movementPattern: "deadlift",
    description: "Pull clean. Reset clean.",
    difficulty: "advanced",
    goal: "Maintain deliberate deadlift rhythm through every phase.",
    primaryCue: "Set tension before pull, then return with control.",
    durationHint: "3-5 reps",
    scoringMode: "rhythm",
    isActive: true,
  },
  {
    id: "metronome-free",
    slug: "metronome-free",
    name: "Metronome Free Lift",
    exerciseType: "custom_other",
    targetBpm: 60,
    movementPattern: "custom",
    description: "Set your own BPM and match clean reps to the beat.",
    difficulty: "beginner",
    goal: "Build timing control across any movement.",
    primaryCue: "Stay clean before chasing speed.",
    durationHint: "30-60 seconds",
    scoringMode: "rhythm",
    isActive: true,
  },
];

export function listChallengeTemplates(includeInactive = false): ChallengeTemplate[] {
  if (includeInactive) {
    return [...CHALLENGE_TEMPLATES];
  }
  return CHALLENGE_TEMPLATES.filter((template) => template.isActive);
}

export function getChallengeTemplateBySlug(
  slug: string
): ChallengeTemplate | null {
  return CHALLENGE_TEMPLATES.find((template) => template.slug === slug) ?? null;
}

