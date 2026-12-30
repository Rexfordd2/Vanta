/**
 * Movement Lab: the ideas deck.
 *
 * Each idea is a short prompt an athlete can film in a few seconds, from any
 * sport, plus which general measures grade it and the target that earns full
 * marks on each. The targets are game targets for a provisional grade, not
 * physiological thresholds or norms. Freestyle grades whatever was filmed with
 * the default mix.
 */

import type { AnalysisCameraAngle } from "@/types/analysis";
import { orderSports } from "@/lib/solo/sports";

/** The kinds of take the general grader understands. */
export type MovementKind = "reps" | "hold" | "power" | "range" | "flow";

/** General measures the grader can read from any clip. */
export type MeasureId =
  | "range"
  | "rhythm"
  | "symmetry"
  | "volume"
  | "speed"
  | "lift"
  | "stillness";

export interface MovementIdea {
  id: string;
  title: string;
  /** One line that sells it. */
  pitch: string;
  /** What to do, in one or two short sentences. */
  howTo: string;
  kind: MovementKind;
  /** Sports or settings it fits. "Any" means anyone. */
  sports: readonly string[];
  /** Best camera view and what has to be in frame. */
  view: AnalysisCameraAngle;
  /** How much each measure counts. Weights need not sum to 1. */
  weights: Partial<Record<MeasureId, number>>;
  /** Values that earn 100 on a measure, where the default doesn't fit. */
  targets?: Partial<MeasureTargets>;
}

export interface MeasureTargets {
  /** Degrees of travel on the joint that moved most. */
  rangeDeg: number;
  /** Repeats in the clip. */
  reps: number;
  /** Fastest body point, in body lengths per second. */
  speedBodyPerSec: number;
  /** Hips above their starting height, as a share of body length. */
  liftShare: number;
  /** Seconds held still. */
  holdSec: number;
}

export const DEFAULT_TARGETS: MeasureTargets = {
  rangeDeg: 110,
  reps: 8,
  speedBodyPerSec: 3,
  liftShare: 0.25,
  holdSec: 20,
};

export const MEASURE_LABELS: Record<MeasureId, string> = {
  range: "Range",
  rhythm: "Rhythm",
  symmetry: "Balance left to right",
  volume: "Reps",
  speed: "Speed",
  lift: "Lift",
  stillness: "Stillness",
};

/** One plain fix per measure, used when it is the lowest score. */
export const MEASURE_FIXES: Record<MeasureId, string> = {
  range: "Move through a bigger range. Go a little deeper or reach a little further each rep.",
  rhythm: "Keep each rep the same speed. Count a steady beat in your head.",
  symmetry: "Even out both sides. Match the weaker side's depth and timing to the stronger one.",
  volume: "Fit more clean reps into the clip without rushing them.",
  speed: "Be quicker at the fast part. Snap through the drive instead of pushing slowly.",
  lift: "Push the floor away harder to get your hips higher.",
  stillness: "Hold steadier. Brace your middle and keep your eyes on one spot.",
};

/** Praise for the highest score. */
export const MEASURE_STRENGTHS: Record<MeasureId, string> = {
  range: "You moved through a big range.",
  rhythm: "Your reps kept a steady rhythm.",
  symmetry: "Both sides moved evenly.",
  volume: "You put in plenty of reps.",
  speed: "You were quick at the fast part.",
  lift: "You got your hips well off the ground.",
  stillness: "You held very still.",
};

export const FREESTYLE: MovementIdea = {
  id: "freestyle",
  title: "Freestyle",
  pitch: "Film any movement. Vanta grades what it sees.",
  howTo: "Pick anything: a drill, a lift, a dance move, a swing. Keep your whole body in frame.",
  kind: "flow",
  sports: ["Any"],
  view: "front",
  weights: { range: 1, rhythm: 1, symmetry: 1, speed: 1 },
};

export const MOVEMENT_IDEAS: readonly MovementIdea[] = [
  {
    id: "bodyweight-squat",
    title: "Squat rhythm",
    pitch: "Ten squats, same speed every time.",
    howTo: "Feet shoulder width, sit down and stand up for about ten reps.",
    kind: "reps",
    sports: ["Any", "Strength"],
    view: "side",
    weights: { range: 1.2, rhythm: 1, volume: 0.6 },
    targets: { rangeDeg: 100, reps: 10 },
  },
  {
    id: "push-up-tempo",
    title: "Push-up tempo",
    pitch: "How steady are your push-ups?",
    howTo: "Film from the side and do as many clean push-ups as you can in 20 seconds.",
    kind: "reps",
    sports: ["Any", "Strength", "Football"],
    view: "side",
    weights: { range: 1, rhythm: 1.2, volume: 0.8 },
    targets: { rangeDeg: 70, reps: 12 },
  },
  {
    id: "vertical-hop",
    title: "Max hop",
    pitch: "One big jump. How high do the hips go?",
    howTo: "Stand still for a second, then jump as high as you can and land.",
    kind: "power",
    sports: ["Basketball", "Volleyball", "Track", "Football"],
    view: "side",
    weights: { lift: 1.5, speed: 1 },
  },
  {
    id: "skater-hops",
    title: "Skater hops",
    pitch: "Side to side, both legs pulling their weight.",
    howTo: "Bound from one foot to the other, side to side, for about ten hops. Film from the front.",
    kind: "reps",
    sports: ["Hockey", "Soccer", "Tennis", "Basketball"],
    view: "front",
    weights: { symmetry: 1.3, rhythm: 1, speed: 0.8 },
  },
  {
    id: "single-leg-balance",
    title: "One-leg hold",
    pitch: "Stand on one leg. Don't wobble.",
    howTo: "Lift one foot and hold for up to 20 seconds, arms wherever you like.",
    kind: "hold",
    sports: ["Any", "Soccer", "Dance", "Martial arts"],
    view: "front",
    weights: { stillness: 1.5 },
    targets: { holdSec: 20 },
  },
  {
    id: "plank-hold",
    title: "Plank lock",
    pitch: "A plank so still it looks like a photo.",
    howTo: "Film from the side and hold a plank for up to 30 seconds.",
    kind: "hold",
    sports: ["Any", "Strength"],
    view: "side",
    weights: { stillness: 1.5 },
    targets: { holdSec: 30 },
  },
  {
    id: "shadow-boxing",
    title: "Shadow combo",
    pitch: "Fast hands, both sides.",
    howTo: "Throw punches for ten seconds, left and right, facing the camera.",
    kind: "flow",
    sports: ["Boxing", "Martial arts"],
    view: "front",
    weights: { speed: 1.3, symmetry: 1, rhythm: 0.6 },
    targets: { speedBodyPerSec: 4 },
  },
  {
    id: "swing-check",
    title: "Swing check",
    pitch: "Bat, club or racket: how fast is the swing?",
    howTo: "Take three full swings, side on, with or without the bat, club or racket.",
    kind: "power",
    sports: ["Baseball", "Softball", "Golf", "Tennis"],
    view: "front",
    weights: { speed: 1.4, range: 1 },
    targets: { speedBodyPerSec: 4, rangeDeg: 140 },
  },
  {
    id: "overhead-reach",
    title: "Overhead reach",
    pitch: "How far do the arms really go?",
    howTo: "Raise both arms slowly overhead and back down, five times, facing the camera.",
    kind: "range",
    sports: ["Swimming", "Volleyball", "Any"],
    view: "front",
    weights: { range: 1.4, symmetry: 1, rhythm: 0.5 },
    targets: { rangeDeg: 160, reps: 5 },
  },
  {
    id: "lunge-walk",
    title: "Lunge line",
    pitch: "Deep lunges, both legs the same.",
    howTo: "Lunge in place, alternating legs, for about eight reps. Film from the side.",
    kind: "reps",
    sports: ["Any", "Football", "Soccer"],
    view: "side",
    weights: { range: 1, symmetry: 1, rhythm: 0.8 },
  },
  {
    id: "high-knees",
    title: "High knees burst",
    pitch: "Ten seconds of fast feet.",
    howTo: "Run in place driving your knees up, as fast as you can for ten seconds.",
    kind: "reps",
    sports: ["Track", "Football", "Soccer"],
    view: "front",
    weights: { speed: 1, volume: 1, symmetry: 0.8 },
    targets: { reps: 20 },
  },
  {
    id: "dance-groove",
    title: "Groove check",
    pitch: "Dance to a beat. Stay on it.",
    howTo: "Play a song and move to it for about fifteen seconds.",
    kind: "flow",
    sports: ["Dance", "Any"],
    view: "front",
    weights: { rhythm: 1.4, range: 0.8, speed: 0.6 },
  },
  {
    id: "defensive-slides",
    title: "Defensive slides",
    pitch: "Low, quick and even both ways.",
    howTo: "Stay in a low stance and slide side to side for about ten seconds. Film from the front.",
    kind: "reps",
    sports: ["Basketball", "Volleyball"],
    view: "front",
    weights: { symmetry: 1.2, speed: 1, rhythm: 0.8 },
    targets: { reps: 10 },
  },
  {
    id: "jump-shot-rise",
    title: "Jump shot rise",
    pitch: "Same rise, same release, every shot.",
    howTo: "Take five jump shots in place, with or without a ball, side on to the camera.",
    kind: "reps",
    sports: ["Basketball"],
    view: "side",
    weights: { rhythm: 1.2, lift: 1, symmetry: 0.6 },
    targets: { reps: 5, liftShare: 0.15 },
  },
  {
    id: "approach-jump",
    title: "Approach jump",
    pitch: "Two quick steps, then up.",
    howTo: "Take a short two or three step approach and jump as high as you can, arms swinging up. Film from the side.",
    kind: "power",
    sports: ["Volleyball", "Basketball"],
    view: "side",
    weights: { lift: 1.5, speed: 1 },
    targets: { liftShare: 0.3 },
  },
  {
    id: "arm-swing",
    title: "Attack arm swing",
    pitch: "Full reach, fast snap.",
    howTo: "Swing your hitting arm overhead like a spike, five times, facing the camera.",
    kind: "range",
    sports: ["Volleyball"],
    view: "front",
    weights: { speed: 1.2, range: 1.2 },
    targets: { rangeDeg: 160, reps: 5, speedBodyPerSec: 4 },
  },
  {
    id: "throw-motion",
    title: "Throw motion",
    pitch: "Long arm path, quick finish.",
    howTo: "Make five full throwing motions, with or without a ball, facing the camera.",
    kind: "power",
    sports: ["Baseball", "Softball", "Football"],
    view: "front",
    weights: { speed: 1.3, range: 1 },
    targets: { rangeDeg: 150, speedBodyPerSec: 4, reps: 5 },
  },
  {
    id: "fielder-shuffle",
    title: "Fielder's shuffle",
    pitch: "Ready stance, quick feet, both directions.",
    howTo: "From a ready stance, shuffle three steps left and three right, four times. Film from the front.",
    kind: "reps",
    sports: ["Baseball", "Softball", "Soccer"],
    view: "front",
    weights: { symmetry: 1.2, speed: 1, rhythm: 0.6 },
    targets: { reps: 8 },
  },
  {
    id: "a-skip",
    title: "A-skip rhythm",
    pitch: "Knee up, toe up, on a steady beat.",
    howTo: "A-skip in place for about ten seconds, driving the knee up each step. Film from the side.",
    kind: "reps",
    sports: ["Track", "Football", "Soccer"],
    view: "side",
    weights: { rhythm: 1.3, symmetry: 1, range: 0.6 },
    targets: { reps: 16 },
  },
  {
    id: "bounding",
    title: "Bounding",
    pitch: "Big, springy strides off each leg.",
    howTo: "Bound in place or across the frame, pushing high off each leg, for about six bounds. Film from the side.",
    kind: "power",
    sports: ["Track"],
    view: "side",
    weights: { lift: 1.2, symmetry: 1, speed: 0.8 },
    targets: { liftShare: 0.2, reps: 6 },
  },
  {
    id: "toe-taps",
    title: "Toe taps",
    pitch: "Fast, light feet on the ball.",
    howTo: "Tap the top of a ball (or a spot on the floor) with alternating feet for ten seconds. Film from the front.",
    kind: "reps",
    sports: ["Soccer"],
    view: "front",
    weights: { speed: 1, rhythm: 1, symmetry: 1, volume: 0.6 },
    targets: { reps: 24 },
  },
];

export function allIdeas(): readonly MovementIdea[] {
  return [FREESTYLE, ...MOVEMENT_IDEAS];
}

export function getIdea(id: string): MovementIdea | null {
  return allIdeas().find((idea) => idea.id === id) ?? null;
}

/**
 * Every sport named by any idea: "Any" first, then the core training sports
 * (football, basketball, volleyball, baseball, softball, track, soccer), then
 * the rest alphabetically.
 */
export function ideaSports(): string[] {
  const set = new Set<string>();
  for (const idea of MOVEMENT_IDEAS) for (const sport of idea.sports) set.add(sport);
  return orderSports(set);
}

/** Ideas that fit a sport. "Any" or null shows all of them. */
export function ideasForSport(sport: string | null): MovementIdea[] {
  if (!sport || sport === "Any") return [...MOVEMENT_IDEAS];
  return MOVEMENT_IDEAS.filter((idea) => idea.sports.includes(sport));
}

/** A random idea, skipping the one just shown. `rand` is injectable for tests. */
export function surpriseIdea(skipId: string | null, rand: () => number = Math.random): MovementIdea {
  const pool = MOVEMENT_IDEAS.filter((idea) => idea.id !== skipId);
  const index = Math.min(pool.length - 1, Math.floor(rand() * pool.length));
  return pool[index]!;
}

export function targetsFor(idea: MovementIdea): MeasureTargets {
  return { ...DEFAULT_TARGETS, ...(idea.targets ?? {}) };
}
