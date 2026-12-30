/**
 * Workout builder: picks exercises from the library for a goal, a level, an
 * intent, a session length and the kit at hand, and lays them out in training
 * order (warm-up, speed, power, strength, trunk, cool-down).
 *
 * Pure and seeded: the same input and seed always give the same workout, so a
 * shuffle is just a new seed. Saved workouts stay in this browser only.
 */

import { allExercises } from "./catalog";
import type { EquipmentId, ExerciseEntry, ExerciseLevel } from "./types";

export type WorkoutGoal = "speed" | "agility" | "jump" | "strength" | "core" | "mobility" | "allround";
export type WorkoutIntent = "technique" | "explosive" | "strength" | "muscle" | "conditioning" | "recovery";
export type WorkoutMinutes = 20 | 30 | 45 | 60;
export type KitBucket = "bands" | "free" | "medball" | "boxes" | "pullup" | "barbell" | "gym" | "sled" | "partner";
export type WorkoutBlock = "warmup" | "speed" | "power" | "strength" | "trunk" | "mobility" | "cooldown";

export const GOAL_LABELS: Record<WorkoutGoal, string> = {
  speed: "Speed",
  agility: "Agility",
  jump: "Jump and power",
  strength: "Strength",
  core: "Core",
  mobility: "Mobility",
  allround: "All-round",
};

export const WORKOUT_INTENT_LABELS: Record<WorkoutIntent, string> = {
  technique: "Technique",
  explosive: "Explosive",
  strength: "Strength",
  muscle: "Build muscle",
  conditioning: "Conditioning",
  recovery: "Recovery",
};

export const KIT_LABELS: Record<KitBucket, string> = {
  bands: "Bands",
  free: "Dumbbells, kettlebells, plates",
  medball: "Med ball",
  boxes: "Box, bench, hurdles",
  pullup: "Pull-up bar",
  barbell: "Barbell, trap bar, landmine",
  gym: "Cable, Swiss ball, gym machines",
  sled: "Sled, strongman kit",
  partner: "Partner or ball",
};

export const BLOCK_LABELS: Record<WorkoutBlock, string> = {
  warmup: "Warm-up",
  speed: "Speed and agility",
  power: "Power",
  strength: "Strength",
  trunk: "Trunk",
  mobility: "Mobility",
  cooldown: "Cool-down",
};

export const GOAL_ORDER: readonly WorkoutGoal[] = ["speed", "agility", "jump", "strength", "core", "mobility", "allround"];
export const WORKOUT_INTENT_ORDER: readonly WorkoutIntent[] = ["technique", "explosive", "strength", "muscle", "conditioning", "recovery"];
export const MINUTE_OPTIONS: readonly WorkoutMinutes[] = [20, 30, 45, 60];
export const KIT_ORDER: readonly KitBucket[] = ["bands", "free", "medball", "boxes", "pullup", "barbell", "gym", "sled", "partner"];

const BUCKET_KIT: Record<KitBucket, readonly EquipmentId[]> = {
  bands: ["band"],
  free: ["dumbbell", "kettlebell", "plate"],
  medball: ["medball"],
  boxes: ["box", "bench", "hurdle"],
  pullup: ["pullupbar"],
  barbell: ["barbell", "trapbar", "landmine"],
  gym: ["cable", "swissball", "other"],
  sled: ["sled", "strongman"],
  partner: ["partner", "ball"],
};

/** Kit that's always there: the floor and a wall. */
const ALWAYS: readonly EquipmentId[] = ["none", "wall"];

export interface BuilderInput {
  goal: WorkoutGoal;
  level: ExerciseLevel;
  intent: WorkoutIntent;
  minutes: WorkoutMinutes;
  kit: readonly KitBucket[];
  seed?: number;
}

export type Slot =
  | "speed"
  | "agility"
  | "power"
  | "powerLower"
  | "powerUpper"
  | "upperPush"
  | "upperPull"
  | "upperAccessory"
  | "lowerStrength"
  | "lowerPost"
  | "trunk"
  | "mobilityMain"
  | "warmDynamic"
  | "warmActivation"
  | "cooldown";

export interface WorkoutItem {
  exercise: ExerciseEntry;
  block: WorkoutBlock;
  slot: Slot;
  /** Sets and reps, or time, in plain words. */
  prescription: string;
}

export interface Workout {
  input: Required<BuilderInput>;
  items: WorkoutItem[];
  /** Slots that had nothing to fit the kit and level, if any. */
  missing: number;
}

const MAIN_COUNT: Record<WorkoutMinutes, number> = { 20: 3, 30: 4, 45: 6, 60: 8 };

const GOAL_SLOTS: Record<WorkoutGoal, readonly Slot[]> = {
  speed: ["speed", "speed", "powerLower", "lowerStrength", "speed", "powerLower", "trunk", "lowerPost"],
  agility: ["agility", "agility", "powerLower", "lowerStrength", "agility", "trunk", "powerLower", "lowerPost"],
  jump: ["powerLower", "powerLower", "lowerStrength", "powerLower", "lowerPost", "powerUpper", "trunk", "lowerStrength"],
  strength: ["lowerStrength", "upperPush", "upperPull", "lowerPost", "trunk", "upperPush", "upperAccessory", "upperPull"],
  core: ["trunk", "trunk", "trunk", "lowerStrength", "trunk", "upperPull", "trunk", "powerUpper"],
  mobility: ["mobilityMain", "mobilityMain", "mobilityMain", "mobilityMain", "mobilityMain", "mobilityMain", "mobilityMain", "mobilityMain"],
  allround: ["power", "lowerStrength", "upperPush", "upperPull", "speed", "trunk", "agility", "lowerPost"],
};

function inSlot(slot: Slot, e: ExerciseEntry): boolean {
  switch (slot) {
    case "speed":
      return e.category === "speed";
    case "agility":
      return e.category === "agility";
    case "power":
      return e.category === "power";
    case "powerLower":
      return e.category === "power" && e.group !== "Med Ball";
    case "powerUpper":
      return e.category === "power" && e.group === "Med Ball";
    case "upperPush":
      return e.category === "upper" && e.group === "Push";
    case "upperPull":
      return e.category === "upper" && e.group === "Pull";
    case "upperAccessory":
      return e.category === "upper" && (e.group === "Shoulders" || e.group === "Arms");
    case "lowerStrength":
      return e.category === "lower" && (e.group === "Squat" || e.group === "Deadlift" || e.group === "Unilateral");
    case "lowerPost":
      return e.category === "lower" && (e.group === "Posterior Chain" || e.group === "Glutes" || e.group === "Hamstrings");
    case "trunk":
      return e.category === "trunk";
    case "mobilityMain":
      return e.category === "mobility" && e.group !== "Static";
    case "warmDynamic":
      return e.category === "mobility" && e.group === "Dynamic";
    case "warmActivation":
      return e.category === "mobility" && e.group === "Correctives";
    case "cooldown":
      return e.category === "mobility" && e.group === "Static";
  }
}

function blockFor(slot: Slot): WorkoutBlock {
  switch (slot) {
    case "speed":
    case "agility":
      return "speed";
    case "power":
    case "powerLower":
    case "powerUpper":
      return "power";
    case "upperPush":
    case "upperPull":
    case "upperAccessory":
    case "lowerStrength":
    case "lowerPost":
      return "strength";
    case "trunk":
      return "trunk";
    case "mobilityMain":
      return "mobility";
    case "warmDynamic":
    case "warmActivation":
      return "warmup";
    case "cooldown":
      return "cooldown";
  }
}

const BLOCK_ORDER: readonly WorkoutBlock[] = ["warmup", "speed", "power", "strength", "trunk", "mobility", "cooldown"];

/** The kit a set of buckets gives, with the floor and a wall always in. */
export function kitFrom(buckets: readonly KitBucket[]): Set<EquipmentId> {
  const have = new Set<EquipmentId>(ALWAYS);
  for (const b of buckets) for (const k of BUCKET_KIT[b]) have.add(k);
  return have;
}

/**
 * Whether the athlete has the kit for an exercise. Names that offer a choice
 * ("DB/BB …") need one of the two; a band or a cable will do for band and
 * cable work.
 */
export function hasKit(e: ExerciseEntry, have: ReadonlySet<EquipmentId>): boolean {
  const kit = e.equipment;
  if (/\bDB\/BB\b/.test(e.name)) {
    const rest = kit.filter((k) => k !== "dumbbell" && k !== "barbell");
    return (have.has("dumbbell") || have.has("barbell")) && rest.every((k) => have.has(k));
  }
  if (kit.includes("band") && kit.includes("cable")) {
    const rest = kit.filter((k) => k !== "band" && k !== "cable");
    return (have.has("band") || have.has("cable")) && rest.every((k) => have.has(k));
  }
  return kit.every((k) => have.has(k));
}

/** Small, fast, seeded random numbers (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function intentMatches(intent: WorkoutIntent, e: ExerciseEntry): boolean {
  if (intent === "recovery") return e.intents.includes("mobility");
  return e.intents.includes(intent);
}

/**
 * Candidates for a slot, best first: the athlete's level before easier ones
 * (harder ones are left out), the chosen intent first, then a seeded order.
 */
function candidates(slot: Slot, input: Required<BuilderInput>, have: ReadonlySet<EquipmentId>, region?: ExerciseEntry["region"]): ExerciseEntry[] {
  const rand = seededRandom(input.seed * 31 + slotSalt(slot));
  const pool = allExercises()
    .filter((e) => inSlot(slot, e) && hasKit(e, have) && e.level <= input.level)
    .filter((e) => slot !== "cooldown" || e.camera.idea.kind === "hold")
    .map((e) => {
      const warm = slot === "warmDynamic" || slot === "warmActivation" || slot === "cooldown";
      // Warm-ups and cool-downs stay easy; main work matches the athlete's level.
      let score = warm ? (e.level === 1 ? 4 : 0) : e.level === input.level ? 4 : e.level === input.level - 1 ? 2 : 0;
      if (e.intents[0] === input.intent) score += 3;
      else if (intentMatches(input.intent, e)) score += 1;
      if (region && e.region !== "full" && e.region === region) score += 2;
      if (e.camera.fit === "full") score += 1;
      return { e, score, tie: rand() };
    });
  pool.sort((a, b) => b.score - a.score || a.tie - b.tie);
  return pool.map((p) => p.e);
}

function slotSalt(slot: Slot): number {
  let h = 0;
  for (let i = 0; i < slot.length; i++) h = (h * 33 + slot.charCodeAt(i)) >>> 0;
  return h % 9973;
}

/** Sets and reps, or time, for an exercise in a block, by intent. */
export function prescriptionFor(e: ExerciseEntry, block: WorkoutBlock, intent: WorkoutIntent): string {
  const kind = e.camera.idea.kind;
  if (block === "warmup") return kind === "flow" ? "1 × 20 m" : kind === "hold" ? "1 × 20 s" : "1 × 8 each side";
  if (block === "cooldown") return "2 × 30 s each side";
  if (block === "mobility") return kind === "hold" ? "2 × 30 s" : "2 × 8 each side";
  if (intent === "conditioning") return kind === "hold" ? "3 rounds: 30 s on, 30 s off" : "3 rounds: 40 s on, 20 s off";
  if (kind === "hold") {
    if (intent === "technique") return "2 × 20 s";
    if (intent === "muscle") return "3 × 40 s";
    return "3 × 30 s";
  }
  if (kind === "flow") return intent === "strength" ? "4 × 20 m, heavy" : "3 × 20 m";
  if (block === "speed") {
    if (intent === "technique") return "4 × 2 reps, walk back";
    return "5 × 1 rep, full rest";
  }
  if (block === "power") {
    if (intent === "technique") return "3 × 3, full rest";
    if (intent === "muscle") return "3 × 5";
    return "4 × 3, full rest";
  }
  if (block === "trunk") {
    if (intent === "muscle") return "3 × 12";
    if (intent === "technique") return "2 × 8, slow";
    return "3 × 8";
  }
  // strength
  switch (intent) {
    case "technique":
      return "3 × 6, smooth";
    case "explosive":
      return "4 × 3, move fast";
    case "strength":
      return "4 × 5";
    case "muscle":
      return "3 × 10";
    default:
      return "3 × 8";
  }
}

function withDefaults(input: BuilderInput): Required<BuilderInput> {
  return { ...input, kit: [...input.kit], seed: input.seed ?? 1 };
}

/** Builds a workout. Each exercise appears once (by name). */
export function buildWorkout(raw: BuilderInput): Workout {
  const input = withDefaults(raw);
  const have = kitFrom(input.kit);
  const used = new Set<string>();
  const items: WorkoutItem[] = [];
  let missing = 0;

  const recovery = input.intent === "recovery";
  const mainSlots: Slot[] = (recovery ? GOAL_SLOTS.mobility : GOAL_SLOTS[input.goal]).slice(0, MAIN_COUNT[input.minutes]);

  const take = (slot: Slot, region?: ExerciseEntry["region"]) => {
    const pick = candidates(slot, input, have, region).find((e) => !used.has(e.name.toLowerCase()));
    if (!pick) {
      missing += 1;
      return;
    }
    used.add(pick.name.toLowerCase());
    const block = blockFor(slot);
    items.push({ exercise: pick, block, slot, prescription: prescriptionFor(pick, block, input.intent) });
  };

  for (const slot of mainSlots) take(slot);

  const mains = items.filter((i) => i.block !== "warmup" && i.block !== "cooldown");
  const lower = mains.filter((i) => i.exercise.region === "lower").length;
  const upper = mains.filter((i) => i.exercise.region === "upper").length;
  const region: ExerciseEntry["region"] = lower > upper ? "lower" : upper > lower ? "upper" : "full";

  const warmCount = input.minutes === 20 ? 2 : 3;
  const warmSlots: Slot[] = ["warmDynamic", "warmActivation", "warmDynamic"].slice(0, warmCount) as Slot[];
  for (const slot of warmSlots) take(slot, region);

  const coolCount = recovery || input.goal === "mobility" ? 3 : input.minutes === 20 ? 1 : 2;
  for (let i = 0; i < coolCount; i++) take("cooldown", region);

  items.sort((a, b) => BLOCK_ORDER.indexOf(a.block) - BLOCK_ORDER.indexOf(b.block));
  return { input, items, missing };
}

/**
 * Swaps one exercise for the next one that fits the same slot and isn't in
 * the workout yet. Returns the workout unchanged if nothing else fits.
 */
export function swapItem(workout: Workout, index: number): Workout {
  const current = workout.items[index];
  if (!current) return workout;
  const have = kitFrom(workout.input.kit);
  const taken = new Set(workout.items.map((i) => i.exercise.name.toLowerCase()));
  const list = candidates(current.slot, workout.input, have);
  const at = list.findIndex((e) => e.id === current.exercise.id);
  const ordered = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))];
  const next = ordered.find((e) => !taken.has(e.name.toLowerCase()));
  if (!next) return workout;
  const items = workout.items.slice();
  items[index] = { ...current, exercise: next, prescription: prescriptionFor(next, current.block, workout.input.intent) };
  return { ...workout, items };
}

/** A short name for a workout, e.g. "Speed, explosive, 30 min". */
export function workoutTitle(input: Pick<BuilderInput, "goal" | "intent" | "minutes">): string {
  return `${GOAL_LABELS[input.goal]}, ${WORKOUT_INTENT_LABELS[input.intent].toLowerCase()}, ${input.minutes} min`;
}

// ---------------------------------------------------------------------------
// Saved workouts, in this browser only

export const WORKOUTS_STORAGE_KEY = "vanta.workouts.v1";
const MAX_SAVED = 20;

export interface SavedWorkout {
  id: string;
  title: string;
  savedAt: string;
  input: Required<BuilderInput>;
  items: { exerciseId: string; block: WorkoutBlock; slot: Slot; prescription: string }[];
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadSavedWorkouts(): SavedWorkout[] {
  const s = storage();
  if (!s) return [];
  try {
    const raw = JSON.parse(s.getItem(WORKOUTS_STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as SavedWorkout[]).filter((w) => w && typeof w.id === "string" && Array.isArray(w.items)) : [];
  } catch {
    return [];
  }
}

export function saveWorkout(workout: Workout, now: Date = new Date()): SavedWorkout[] {
  const entry: SavedWorkout = {
    id: `w-${now.getTime().toString(36)}`,
    title: workoutTitle(workout.input),
    savedAt: now.toISOString(),
    input: workout.input,
    items: workout.items.map((i) => ({ exerciseId: i.exercise.id, block: i.block, slot: i.slot, prescription: i.prescription })),
  };
  const list = [entry, ...loadSavedWorkouts()].slice(0, MAX_SAVED);
  storage()?.setItem(WORKOUTS_STORAGE_KEY, JSON.stringify(list));
  return list;
}

export function deleteSavedWorkout(id: string): SavedWorkout[] {
  const list = loadSavedWorkouts().filter((w) => w.id !== id);
  storage()?.setItem(WORKOUTS_STORAGE_KEY, JSON.stringify(list));
  return list;
}

/** Turns a saved workout back into one the screen can show; drops exercises no longer in the library. */
export function restoreWorkout(saved: SavedWorkout): Workout {
  const byId = new Map(allExercises().map((e) => [e.id, e]));
  const items: WorkoutItem[] = [];
  for (const i of saved.items) {
    const exercise = byId.get(i.exerciseId);
    if (exercise) items.push({ exercise, block: i.block, slot: i.slot, prescription: i.prescription });
  }
  return { input: saved.input, items, missing: saved.items.length - items.length };
}
