/**
 * The exercise library with everything the app needs on each exercise: a
 * level, the kit it needs, what sessions it suits, and how the phone camera
 * grades it with the Movement Lab general grader.
 *
 * Levels, kit and intent are first estimates read from each exercise's name
 * and group, not a coach's rating. They live in rules here, not in the data,
 * so a coach can correct them in one place.
 */

import type { Route } from "next";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MeasureTargets, MeasureId, MovementIdea, MovementKind } from "@/lib/movement-lab/challenges";
import { EXERCISE_ROWS } from "./catalog-data";
import type {
  CameraFit,
  EquipmentId,
  ExerciseCategoryId,
  ExerciseEntry,
  ExerciseIntent,
  ExerciseLevel,
} from "./types";

export const CATEGORY_LABELS: Record<ExerciseCategoryId, string> = {
  speed: "Speed",
  agility: "Change of direction and agility",
  power: "Power",
  upper: "Upper body strength",
  lower: "Lower body strength",
  trunk: "Trunk",
  mobility: "Mobility and activation",
};

export const CATEGORY_ORDER: readonly ExerciseCategoryId[] = ["speed", "agility", "power", "upper", "lower", "trunk", "mobility"];

export const LEVEL_LABELS: Record<ExerciseLevel, string> = { 1: "Beginner", 2: "Intermediate", 3: "Advanced" };

export const INTENT_LABELS: Record<ExerciseIntent, string> = {
  warmup: "Warm-up",
  technique: "Technique",
  explosive: "Explosive",
  strength: "Strength",
  muscle: "Build muscle",
  conditioning: "Conditioning",
  mobility: "Mobility",
};

export const FIT_LABELS: Record<CameraFit, string> = {
  full: "Camera graded",
  partial: "Partly graded",
  timer: "Hold timer",
};

export const EQUIPMENT_LABELS: Record<EquipmentId, string> = {
  none: "No equipment",
  band: "Band",
  dumbbell: "Dumbbells",
  kettlebell: "Kettlebell",
  medball: "Med ball",
  box: "Box or step",
  hurdle: "Hurdles",
  barbell: "Barbell",
  bench: "Bench",
  pullupbar: "Pull-up bar",
  cable: "Cable machine",
  sled: "Sled",
  landmine: "Landmine",
  trapbar: "Trap bar",
  swissball: "Swiss ball",
  plate: "Weight plate",
  wall: "Wall",
  partner: "Partner or coach",
  ball: "Tennis ball",
  strongman: "Strongman kit",
  other: "Other gym kit",
};

// ---------------------------------------------------------------------------
// Camera profiles

interface Profile {
  kind: MovementKind;
  view: AnalysisCameraAngle;
  weights: Partial<Record<MeasureId, number>>;
  targets?: Partial<MeasureTargets>;
  fit: CameraFit;
  tip: string;
  howTo: string;
}

const SIDE_WHOLE = "Film from the side with your whole body in frame.";
const FRONT_WHOLE = "Film from the front with your whole body in frame.";

const P = {
  sprintStart: {
    kind: "power", view: "side", weights: { speed: 1.4, range: 0.6 }, fit: "partial",
    tip: "Film from the side, a few steps away. The grade reads the start and first steps before you leave the frame.",
    howTo: "Set up, start, and drive out for three or four steps.",
  },
  sprintRun: {
    kind: "flow", view: "side", weights: { speed: 1.3, rhythm: 0.8, range: 0.6 }, fit: "partial",
    tip: "Film from the side, far back, as you run past. The grade reads the strides in frame.",
    howTo: "Run through the frame at the speed the drill asks for.",
  },
  runDrill: {
    kind: "reps", view: "side", weights: { rhythm: 1.2, range: 1, speed: 0.8, volume: 0.4 }, targets: { reps: 16, rangeDeg: 90 }, fit: "full",
    tip: "Film from the side, far back, and move slowly across the frame.",
    howTo: "Do the drill for about ten seconds.",
  },
  lateral: {
    kind: "flow", view: "front", weights: { speed: 1.2, symmetry: 1, rhythm: 0.8 }, fit: "partial",
    tip: "Film from the front, far enough back that both ends of the drill stay in frame.",
    howTo: "Do two or three lengths of the drill.",
  },
  shuttle: {
    kind: "flow", view: "front", weights: { speed: 1.3, symmetry: 0.8 }, fit: "partial",
    tip: "Film from the front at the turn. The grade reads the cut and the first steps out of it.",
    howTo: "Do one rep and make your turn in front of the camera.",
  },
  pogo: {
    kind: "reps", view: "side", weights: { rhythm: 1.2, lift: 1, volume: 0.6 }, targets: { liftShare: 0.06, reps: 12 }, fit: "full",
    tip: `${SIDE_WHOLE} Keep your feet in view.`,
    howTo: "Do 10 to 15 quick, springy hops.",
  },
  broad: {
    kind: "power", view: "side", weights: { speed: 1.2, lift: 1, range: 0.6 }, targets: { liftShare: 0.15 }, fit: "full",
    tip: "Film from the side, far enough back that the take-off and landing are both in frame.",
    howTo: "Do one jump and stick the landing.",
  },
  bounds: {
    kind: "flow", view: "side", weights: { speed: 1, lift: 1, rhythm: 0.8 }, targets: { liftShare: 0.12 }, fit: "partial",
    tip: "Film from the side, far back. The grade reads the contacts in frame.",
    howTo: "Do three or four contacts through the frame.",
  },
  vertical: {
    kind: "power", view: "side", weights: { lift: 1.5, speed: 1 }, fit: "full",
    tip: `${SIDE_WHOLE} Leave room above your head.`,
    howTo: "Do one big jump and land softly.",
  },
  repeatJump: {
    kind: "reps", view: "side", weights: { lift: 1.2, rhythm: 1, speed: 0.6 }, targets: { liftShare: 0.18, reps: 5 }, fit: "full",
    tip: `${SIDE_WHOLE} Leave room above your head.`,
    howTo: "Do four to six jumps in a row.",
  },
  splitJump: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1, lift: 0.6 }, targets: { reps: 8, rangeDeg: 70, liftShare: 0.12 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do six to eight reps.",
  },
  lateralJump: {
    kind: "power", view: "front", weights: { lift: 1, speed: 1, symmetry: 1 }, targets: { liftShare: 0.12 }, fit: "full",
    tip: "Film from the front, far enough back that you land in frame.",
    howTo: "Do one jump each way and stick each landing.",
  },
  skater: {
    kind: "reps", view: "front", weights: { symmetry: 1.2, speed: 1, rhythm: 0.8 }, targets: { reps: 8 }, fit: "full",
    tip: "Film from the front, far enough back that both landings stay in frame.",
    howTo: "Do eight jumps, side to side.",
  },
  medball: {
    kind: "power", view: "side", weights: { speed: 1.5, range: 0.8 }, fit: "partial",
    tip: "Film from the side. The grade reads how fast your body and arms move; the ball isn't tracked.",
    howTo: "Do one throw with full intent.",
  },
  sideToss: {
    kind: "power", view: "front", weights: { speed: 1.5, range: 0.8 }, fit: "partial",
    tip: "Film from the front. The grade reads how fast your body and arms move; the ball isn't tracked.",
    howTo: "Do one throw each side with full intent.",
  },
  pushUp: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1, volume: 0.6 }, targets: { rangeDeg: 70, reps: 10 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do 8 to 10 clean reps.",
  },
  bench: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1, volume: 0.4 }, targets: { rangeDeg: 70, reps: 6 }, fit: "partial",
    tip: "Film from the side at bench height. The grade reads your arms; the bar and bench aren't tracked.",
    howTo: "Do a set of five or six controlled reps.",
  },
  overhead: {
    kind: "reps", view: "front", weights: { range: 1, symmetry: 1, rhythm: 0.8 }, targets: { rangeDeg: 100, reps: 6 }, fit: "full",
    tip: FRONT_WHOLE,
    howTo: "Do a set of five or six controlled reps.",
  },
  jerk: {
    kind: "power", view: "front", weights: { speed: 1.2, range: 0.8, symmetry: 0.6 }, fit: "full",
    tip: FRONT_WHOLE,
    howTo: "Do one fast rep from the start position.",
  },
  row: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1, volume: 0.5 }, targets: { rangeDeg: 70, reps: 8 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do a set of eight controlled reps.",
  },
  machineRow: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1 }, targets: { rangeDeg: 60, reps: 8 }, fit: "partial",
    tip: "Film from the side. The grade reads your arms and trunk; the machine or band isn't tracked.",
    howTo: "Do a set of eight controlled reps.",
  },
  pullUp: {
    kind: "reps", view: "front", weights: { range: 1, symmetry: 0.8, rhythm: 0.8 }, targets: { rangeDeg: 90, reps: 6 }, fit: "full",
    tip: "Film from the front with your hands and feet in frame.",
    howTo: "Do as many clean reps as you can, up to eight.",
  },
  raise: {
    kind: "reps", view: "front", weights: { range: 1, symmetry: 1.2, rhythm: 0.8 }, targets: { rangeDeg: 80, reps: 10 }, fit: "full",
    tip: FRONT_WHOLE,
    howTo: "Do ten slow, even reps.",
  },
  curl: {
    kind: "reps", view: "front", weights: { range: 1, symmetry: 1, rhythm: 1 }, targets: { rangeDeg: 100, reps: 10 }, fit: "full",
    tip: FRONT_WHOLE,
    howTo: "Do ten slow, even reps.",
  },
  triExt: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1 }, targets: { rangeDeg: 90, reps: 10 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do ten slow, even reps.",
  },
  lyingArms: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1 }, targets: { rangeDeg: 70, reps: 10 }, fit: "partial",
    tip: "Film from the side at bench or floor height. The grade reads your arms only.",
    howTo: "Do ten slow, even reps.",
  },
  squat: {
    kind: "reps", view: "side", weights: { range: 1.2, rhythm: 1, volume: 0.6 }, targets: { rangeDeg: 100, reps: 6 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do a set of five or six controlled reps.",
  },
  isoHold: {
    kind: "hold", view: "side", weights: { stillness: 1.5 }, targets: { holdSec: 20 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Get into position and hold it as still as you can for 20 seconds.",
  },
  oscillatory: {
    kind: "reps", view: "side", weights: { rhythm: 1.2, volume: 1, range: 0.4 }, targets: { rangeDeg: 30, reps: 20 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Pulse quickly in the bottom range for about ten seconds.",
  },
  deadlift: {
    kind: "reps", view: "side", weights: { range: 1.2, rhythm: 0.8 }, targets: { rangeDeg: 80, reps: 5 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do a set of three to five controlled reps.",
  },
  lunge: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1, volume: 0.5 }, targets: { rangeDeg: 90, reps: 8 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do eight reps, four each leg.",
  },
  sled: {
    kind: "flow", view: "side", weights: { speed: 1, rhythm: 1 }, fit: "partial",
    tip: "Film from the side, far back, as you go past. The grade reads your steps; the sled isn't tracked.",
    howTo: "Do one push or pull through the frame.",
  },
  hinge: {
    kind: "reps", view: "side", weights: { range: 1.2, rhythm: 1 }, targets: { rangeDeg: 70, reps: 8 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do a set of six to eight controlled reps.",
  },
  swing: {
    kind: "reps", view: "side", weights: { speed: 1.2, range: 1, rhythm: 0.8 }, targets: { rangeDeg: 80, reps: 10 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do ten snappy reps.",
  },
  bridge: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1 }, targets: { rangeDeg: 45, reps: 10 }, fit: "full",
    tip: "Film from the side at floor or bench height with your whole body in frame.",
    howTo: "Do ten reps with a short squeeze at the top.",
  },
  hamCurl: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1 }, targets: { rangeDeg: 70, reps: 6 }, fit: "partial",
    tip: "Film from the side at floor height. The grade reads your hips and knees.",
    howTo: "Do five or six slow reps.",
  },
  calf: {
    kind: "reps", view: "side", weights: { lift: 1, rhythm: 1, volume: 0.6 }, targets: { liftShare: 0.04, reps: 15 }, fit: "partial",
    tip: "Film from the side. The grade reads how your body rises and the rhythm, not the ankle itself.",
    howTo: "Do 12 to 15 reps, or walk for about ten steps.",
  },
  carry: {
    kind: "flow", view: "front", weights: { symmetry: 1, rhythm: 1 }, fit: "partial",
    tip: "Walk toward the camera. The grade reads your posture and steps, not the weight.",
    howTo: "Walk about ten steps toward the camera.",
  },
  strongPower: {
    kind: "power", view: "side", weights: { speed: 1, range: 1 }, fit: "partial",
    tip: "Film from the side. The grade reads your body, not the implement.",
    howTo: "Do one rep with full intent.",
  },
  plankHold: {
    kind: "hold", view: "side", weights: { stillness: 1.5 }, targets: { holdSec: 30 }, fit: "full",
    tip: "Film from the side at floor height with your whole body in frame.",
    howTo: "Hold the position as still as you can for 30 seconds.",
  },
  trunkReps: {
    kind: "reps", view: "side", weights: { rhythm: 1, range: 0.8, symmetry: 0.6 }, targets: { reps: 10, rangeDeg: 60 }, fit: "full",
    tip: "Film from the side at floor height with your whole body in frame.",
    howTo: "Do ten slow reps, alternating sides where the exercise has two.",
  },
  crawl: {
    kind: "flow", view: "side", weights: { rhythm: 1, symmetry: 0.8 }, fit: "partial",
    tip: "Film from the side, far back, as you move across the frame.",
    howTo: "Move across the frame and back.",
  },
  antiRotation: {
    kind: "hold", view: "front", weights: { stillness: 1.5 }, targets: { holdSec: 20 }, fit: "full",
    tip: FRONT_WHOLE,
    howTo: "Hold or press out and keep your body still for 20 seconds.",
  },
  situp: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1, volume: 0.8 }, targets: { rangeDeg: 70, reps: 12 }, fit: "full",
    tip: "Film from the side at floor height with your whole body in frame.",
    howTo: "Do 10 to 12 controlled reps.",
  },
  rotation: {
    kind: "reps", view: "front", weights: { rhythm: 1, symmetry: 1.2, range: 0.6 }, targets: { reps: 10, rangeDeg: 40 }, fit: "partial",
    tip: "Film from the front. The grade reads your arms, hips and rhythm; the twist of the spine isn't measured.",
    howTo: "Do ten reps, five each way.",
  },
  sideBend: {
    kind: "reps", view: "front", weights: { symmetry: 1.2, range: 1, rhythm: 0.8 }, targets: { reps: 10, rangeDeg: 30 }, fit: "partial",
    tip: "Film from the front. The grade reads your shoulders and hips, not the spine itself.",
    howTo: "Do ten reps, five each side.",
  },
  stretch: {
    kind: "hold", view: "side", weights: { stillness: 1 }, targets: { holdSec: 30 }, fit: "timer",
    tip: "Film the hold with your whole body in frame. Vanta times how long and how steadily you hold it; it doesn't judge the stretch.",
    howTo: "Hold the stretch for 30 seconds, breathing slowly.",
  },
  neck: {
    kind: "hold", view: "front", weights: { stillness: 1 }, targets: { holdSec: 20 }, fit: "timer",
    tip: "Film from the front. Vanta doesn't track the head and neck closely, so it only times how steadily you hold.",
    howTo: "Move slowly into each position and hold for about 20 seconds.",
  },
  mobilityFlow: {
    kind: "reps", view: "side", weights: { range: 1.2, rhythm: 1, symmetry: 0.6 }, targets: { reps: 8, rangeDeg: 90 }, fit: "full",
    tip: SIDE_WHOLE,
    howTo: "Do eight slow reps through your full range.",
  },
  floorFlow: {
    kind: "reps", view: "side", weights: { range: 1, rhythm: 1 }, targets: { reps: 8, rangeDeg: 60 }, fit: "partial",
    tip: "Film from the side at floor height. The grade reads your limbs and rhythm.",
    howTo: "Do eight slow reps through your full range.",
  },
  activation: {
    kind: "reps", view: "front", weights: { range: 1, symmetry: 1, rhythm: 1 }, targets: { rangeDeg: 60, reps: 12 }, fit: "partial",
    tip: "Film from the front. The grade reads your arms and rhythm; small shoulder turns are hard for the camera to see.",
    howTo: "Do 10 to 12 slow, even reps.",
  },
  bandWalk: {
    kind: "flow", view: "front", weights: { symmetry: 1.2, rhythm: 1 }, fit: "partial",
    tip: "Film from the front as you walk. The grade reads your steps and posture.",
    howTo: "Take about ten steps each way.",
  },
  warmupFlow: {
    kind: "flow", view: "front", weights: { range: 1, rhythm: 1, symmetry: 1 }, fit: "partial",
    tip: "Film from the front, far back. The grade reads range, rhythm and balance across the drills.",
    howTo: "Film about 20 seconds of your warm-up.",
  },
} satisfies Record<string, Profile>;

type ProfileId = keyof typeof P;

type Rule = readonly [RegExp, ProfileId];

/** First match wins within a group; the group default applies after that. */
function pick(name: string, rules: readonly Rule[], fallback: ProfileId): ProfileId {
  for (const [rx, id] of rules) if (rx.test(name)) return id;
  return fallback;
}

function profileFor(category: ExerciseCategoryId, group: string, subgroup: string | null, name: string): ProfileId {
  switch (category) {
    case "speed":
      if (group === "Acceleration") {
        return pick(name, [
          [/Sled March|Sled Sprint|Sled Resisted|Band Resisted|Band Piston/, "sled"],
          [/Wall/, "runDrill"],
        ], "sprintStart");
      }
      return pick(name, [[/Tempo Run|Build Up|Overspeed/, "sprintRun"]], "runDrill");
    case "agility":
      return group === "Lateral" ? pick(name, [[/Wall Drill|Half Kneeling Start|Ground Start/, "sprintStart"]], "lateral") : "shuttle";
    case "power":
      if (group === "Med Ball") return pick(name, [[/Side Toss|Side Slam|Overhead Side/, "sideToss"]], "medball");
      if (group === "Lateral") return pick(name, [[/Skater|V Jump|Alternating Bounds|Line Hops|Pogo/, "skater"]], "lateralJump");
      if (group === "Lower Limb") return pick(name, [[/Lateral/, "skater"]], "pogo");
      if (group === "Horizontal") {
        return pick(name, [
          [/Bounds|Power Skips|Triple|Double/, "bounds"],
          [/Superman Dives/, "medball"],
        ], "broad");
      }
      return pick(name, [
        [/Oscillatory|Lunge Jump|Russian Lunges|Split Squat Jumps|Split Lunge/, "splitJump"],
        [/Pulsing|Rebound|Multi Hurdle|Linear Hops|Ascending Knee/, "repeatJump"],
        [/Snap Downs|Depth Drop/, "broad"],
        [/Step Up|Step Ups/, "splitJump"],
      ], "vertical");
    case "upper":
      if (group === "Push" && subgroup === "Vertical") {
        return pick(name, [
          [/Jerk|Push Press/, "jerk"],
          [/Pike Push/, "pushUp"],
        ], "overhead");
      }
      if (group === "Push") {
        return pick(name, [
          [/Push Up|Push Ups|Dips/, "pushUp"],
          [/Flies/, "lyingArms"],
          [/Sled Push/, "sled"],
        ], "bench");
      }
      if (group === "Pull" && subgroup === "Vertical") {
        return pick(name, [[/Pulldown/, "machineRow"]], "pullUp");
      }
      if (group === "Pull") {
        return pick(name, [
          [/Cable|Band|Sled|Landmine/, "machineRow"],
          [/Facepull/, "activation"],
        ], "row");
      }
      if (group === "Shoulders") {
        return pick(name, [
          [/Incline|ITY|Wall Walks/, "activation"],
          [/Press/, "overhead"],
          [/Band Snatch/, "jerk"],
        ], "raise");
      }
      if (subgroup === "Extension") return pick(name, [[/Skull|Rolling|Head Bangers/, "lyingArms"]], "triExt");
      return "curl";
    case "lower":
      if (group === "Squat") {
        return pick(name, [
          [/^Iso|BB Iso/, "isoHold"],
          [/Oscillatory/, "oscillatory"],
        ], "squat");
      }
      if (group === "Deadlift") return "deadlift";
      if (group === "Unilateral") {
        return pick(name, [
          [/Iso/, "isoHold"],
          [/Oscillatory/, "oscillatory"],
          [/Sled/, "sled"],
          [/Trap Bar Deadlift/, "deadlift"],
        ], "lunge");
      }
      if (group === "Posterior Chain") return pick(name, [[/Swing/, "swing"]], "hinge");
      if (group === "Glutes") return pick(name, [[/^Iso/, "isoHold"], [/Glute Ham/, "hamCurl"]], "bridge");
      if (group === "Hamstrings") return pick(name, [[/^Iso/, "isoHold"]], "hamCurl");
      if (group === "Lower Limb") return "calf";
      return pick(name, [[/Carry/, "carry"], [/Log Press/, "overhead"]], "strongPower");
    case "trunk":
      if (group === "Static") {
        return pick(name, [
          [/Pallof Press$|Anti Rotation|Stir the Pot/, "antiRotation"],
          [/Carry|Lunges|Seal Walks/, "carry"],
          [/Bear Crawl|Lateral Plank Walks/, "crawl"],
          [/Toss/, "medball"],
          [/Walkouts|Hip Lifts|Pressups|Press Ups|Bird Dog|Dead Bugs|Rolling|Dragon|Circuit|Windmills/, "trunkReps"],
        ], "plankHold");
      }
      if (group === "Flexion") return pick(name, [[/Side Bends/, "sideBend"]], "situp");
      if (group === "Extension") return pick(name, [[/Prone Cobra/, "plankHold"]], "hinge");
      return "rotation";
    case "mobility": {
      if (/Neck|Levator/.test(name)) return "neck";
      if (group === "Static") return pick(name, [[/CARs|Walks|Cossack|Rotations/, "mobilityFlow"]], "stretch");
      if (group === "Dynamic") {
        if (subgroup === "Full Body") return "warmupFlow";
        return pick(name, [
          [/Prone|Lying|Quadruped|Supine|Rollover|Scorpion|Iron Cross|Windshields|Open Books|Cat-Camel|Glute Bridge|Straight Leg Raise|Internal|Thoracic Rot|McKenzie|Frog/, "floorFlow"],
        ], "mobilityFlow");
      }
      if (subgroup === "Upper") return pick(name, [[/Prone|Waiter Walks/, "floorFlow"]], "activation");
      return pick(name, [
        [/Monster Walk|Activation/, "bandWalk"],
        [/Clamshells|Glute Bridge|TKE/, "floorFlow"],
        [/Step|Squat/, "lunge"],
      ], "bandWalk");
    }
  }
}

// ---------------------------------------------------------------------------
// Level, kit, intent, region

const EASY = new RegExp(
  "^(" +
    [
      "Push Ups", "Incline Push Up", "Band Push Up", "Plank", "Side Plank", "Glute Bridge", "Bird Dog", "Dead Bugs", "Sit Ups",
      "Lateral Shuffle", "Carioca Run", "A Skip", "High Knee Run", "Butt Kick Run", "2 Point Start", "Squat Jump",
      "Stationary Pogo Jump", "Stationary Alternating Pogos", "Linear Pogo Jumps", "Linear Alternating Pogo Jump", "Line Hops",
      "Broad Jump", "Box Jump", "Lateral Raise", "DB Curls", "Hammer Curls", "Band Rows", "Band Facepulls", "Step Ups",
      "Reverse Lunge", "Forward Lunge", "Walking Lunge", "Bench Dips", "Superman Holds", "Supermans", "Hollow Holds",
      "Flutter Kicks", "Leg Lifts", "Seated Twists", "Heel Walks", "Toe Walks", "Heel to Toe Walks", "Standing Calf Raise",
      "Seated Calf Raise", "Farmer Carry", "Suitcase Carry", "Band Tricep Extension", "Band Pull Aparts", "Monster Walk",
      "Lateral Monster Walk", "Side Lying Clamshells", "Wall Slides", "Tempo Run", "Bear Crawl", "Prone Cobra",
      "Prone Cobra Holds", "Inverted Row", "Chest Pass", "Med Ball Slam", "Underhand Toss", "Kneeling Med Ball Slam",
      "Kneeling Side Slam", "Kneeling Soccer Toss", "Kneeling Broad Toss", "Half Kneeling Side Toss", "Pallof Press",
      "Band Lat Pulldown", "Lat Pulldown", "DB Front Raise", "Front Plate Raise", "Mountain Climber Starts",
      "Stance to Wall Drill", "Wall Sprint Drill", "Ball Drops", "Half Kneeling Starts", "Lateral Wall Drill", "Mirror Drill",
      "Box Squat", "Glute Bridge w Abduction", "Banded TKE's", "Hip Circle Squat", "Band Hip Circle Squats",
    ].join("|") +
    ")$"
);

const HARD =
  /\b(Single Leg|SL|Depth|Rebound|Reactive|Reaction|React|Weighted|Triple|Clapping|Plyo|Explosive|Dragon|Nordic|Overhead Squat|Snatch Grip|Deficit|Larsen|Overcoming|Iso Extreme|Oscillatory|Triphasic|Tire|Keg|Log|Jerk|Hanging|Overspeed|Partner Release|Falling|Approach|Multi Hurdle|Trap Bar Jumps|Split Squat Jumps|Dimel|Wheel Rollouts|Stir the Pot|Renegade|Rope Pull|Staggered Grip|Glute Ham|Speed Russian|V Ups|Pike Push|Dips|Pull Up|Chin Up|Seal Walks|Superman Dives|Front Rack|Overhead Lunge)\b/;

function baseLevel(category: ExerciseCategoryId, group: string): ExerciseLevel {
  if (category === "mobility") return 1;
  if (category === "trunk" && group === "Static") return 1;
  if (category === "speed" && group === "Top Speed") return 1;
  return 2;
}

export function levelFor(category: ExerciseCategoryId, group: string, name: string): ExerciseLevel {
  if (EASY.test(name)) return 1;
  const base = baseLevel(category, group);
  return HARD.test(name) ? (Math.min(3, base + 1) as ExerciseLevel) : base;
}

const KIT_RULES: readonly (readonly [RegExp, EquipmentId])[] = [
  [/\bBand(ed|s)?\b|Resisted|Assisted|Pallof|Anti Rotation|Dislocations|Pull Aparts|TKE|Monster Walk|Y Cuffs|Hip Circle/, "band"],
  [/\bDB\b|Dumbbell|Hammer Curls|Concentration|Lateral Raise|Rear Delt|Renegade|Single Arm Row|Incline Row|^Scarecrows|Dump the Buckets|Cuban|Head Bangers|Rolling Tricep|Suitcase|Farmer|Single Arm Bench|Single Leg Front|Iso Dynamic/, "dumbbell"],
  [/\bKB\b|Bottoms Up|Waiter/, "kettlebell"],
  [/Med Ball|\bMB\b|Toss|Slam|Chest Pass|Superman Dives/, "medball"],
  [/\bBox\b|Step Up|Step Ups|Step Downs|Elevated|Decel Alt Step|Launches/, "box"],
  [/Hurdle/, "hurdle"],
  [/\bBB\b|^Bench Press|Close Grip Bench|^Incline Bench Press|^Floor Press|Board Press|Pin Press|Larsen|Overcoming ISO Bench|Back Squat|Front Squat|Overhead Squat|^Sumo Squat|^Conventional|Sumo Deadlift|Snatch Grip|Deficit|Dimel|Rack Pulls|^RDL$|^Good Morning$|^Bent Over Row$|^Overhead Press$|^Push Press$|^Z Press|Hip Thrust|Triphasic|Iso Extreme Squat|Iso Extreme Sumo|EZ Bar|Front Rack|Overhead Lunge|Band or Chain|Hex Press|Staggered Stance RDL|^Single Leg RDL$|^Upright Row$/, "barbell"],
  [/Bench|Flies|Bulgarian|Preacher|Skull|Seated Box|^Incline (Hammer|Rear|Plate)|Neutral Press/, "bench"],
  [/Pull Up|Chin Up|Hanging|Inverted (Row|Facepull|Curl)|Rope Inverted/, "pullupbar"],
  [/Cable|Pulldown|^Facepull|Straight Arm/, "cable"],
  [/Sled/, "sled"],
  [/Landmine/, "landmine"],
  [/Trap Bar/, "trapbar"],
  [/Swiss Ball|Stir the Pot/, "swissball"],
  [/Plate|^Weighted Sit Ups$/, "plate"],
  [/Wall/, "wall"],
  [/Partner|Buddy|Mirror Drill|React|Reaction|Nordic|Ball Drops|Ball Drop/, "partner"],
  [/Ball Drop|Ball React/, "ball"],
  [/Keg|Tire|Sandbag|Log Press|Clubbell/, "strongman"],
  [/^Dips$|Glute Ham|Hyperextension|Wheel|Dowel|Rope Pull|Pass Throughs/, "other"],
];

export function equipmentFor(name: string): EquipmentId[] {
  const kit = new Set<EquipmentId>();
  for (const [rx, id] of KIT_RULES) if (rx.test(name)) kit.add(id);
  // Bands cover "resisted and assisted" work; a barbell lift on a bench adds the bench.
  if (/Bench Press|Floor Press|Board Press|Pin Press|Larsen/.test(name) && !/Floor/.test(name)) kit.add("bench");
  return kit.size ? [...kit] : ["none"];
}

export function intentsFor(category: ExerciseCategoryId, group: string, subgroup: string | null, name: string): ExerciseIntent[] {
  const out = new Set<ExerciseIntent>();
  switch (category) {
    case "speed":
      if (group === "Top Speed") {
        out.add("technique");
        if (/Tempo Run/.test(name)) out.add("conditioning");
        else if (/Build Up|Overspeed/.test(name)) out.add("explosive");
        else out.add("warmup");
      } else {
        out.add("explosive");
        out.add("technique");
        if (/Sled|Band Resisted/.test(name)) out.add("strength");
      }
      break;
    case "agility":
      out.add("technique");
      out.add("explosive");
      if (/Shuttle|L Drill|Figure 8|Arc|Circle/.test(name)) out.add("conditioning");
      break;
    case "power":
      out.add("explosive");
      if (group === "Lower Limb" || /Snap Downs|Low Squat to/.test(name)) out.add("technique");
      if (/Pogo|Line Hops|Power Skips/.test(name)) out.add("warmup");
      break;
    case "upper":
    case "lower":
      if (/Jerk|Push Press|Clapping|Plyo|Explosive|Swing|Band Snatch|Launch/.test(name)) {
        out.add("explosive");
        out.add("strength");
      } else if (group === "Arms" || (group === "Shoulders" && !/Press/.test(name)) || /Flies/.test(name)) {
        out.add("muscle");
      } else if (/Carry|Sled|Tire|Keg|Sandbag|Load/.test(name)) {
        out.add("conditioning");
        out.add("strength");
      } else if (group === "Lower Limb") {
        out.add("muscle");
        out.add("warmup");
      } else {
        out.add("strength");
        out.add("muscle");
      }
      if (/Push Ups|Push Up$|Inverted Row|Walking Lunge|Step Ups|Bench Dips/.test(name)) out.add("conditioning");
      break;
    case "trunk":
      out.add("strength");
      if (group !== "Static" || /Bird Dog|Dead Bugs|Walkouts|Bear Crawl/.test(name)) out.add("conditioning");
      if (/Bird Dog|Dead Bugs|Plank$|Side Plank$|Cat|Pallof Press$/.test(name)) out.add("warmup");
      if (/Toss/.test(name)) out.add("explosive");
      break;
    case "mobility":
      out.add("mobility");
      if (group !== "Static") out.add("warmup");
      break;
  }
  if (subgroup === null && category === "mobility") out.add("mobility");
  return [...out];
}

export function regionFor(category: ExerciseCategoryId, group: string, subgroup: string | null): ExerciseEntry["region"] {
  if (category === "upper") return "upper";
  if (category === "trunk") return "full";
  if (category === "power" && group === "Med Ball") return "full";
  if (category === "mobility") return subgroup === "Upper" ? "upper" : subgroup === "Lower" ? "lower" : "full";
  return "lower";
}

// ---------------------------------------------------------------------------
// The catalogue

export const EXERCISE_IDEA_PREFIX = "ex-";

function toEntry(row: (typeof EXERCISE_ROWS)[number]): ExerciseEntry {
  const [id, name, category, group, subgroupRaw] = row;
  const subgroup = subgroupRaw ?? null;
  const profile: Profile = P[profileFor(category, group, subgroup, name)];
  const idea: MovementIdea = {
    id: `${EXERCISE_IDEA_PREFIX}${id}`,
    title: name,
    pitch: `${CATEGORY_LABELS[category]}: ${subgroup ? `${group}, ${subgroup.toLowerCase()}` : group}.`,
    howTo: `${profile.howTo} ${profile.tip}`,
    kind: profile.kind,
    sports: ["Any"],
    view: profile.view,
    weights: profile.weights,
    ...(profile.targets ? { targets: profile.targets } : {}),
  };
  return {
    id,
    name,
    category,
    group,
    subgroup,
    level: levelFor(category, group, name),
    equipment: equipmentFor(name),
    intents: intentsFor(category, group, subgroup, name),
    region: regionFor(category, group, subgroup),
    camera: { fit: profile.fit, tip: profile.tip, idea },
  };
}

let cache: readonly ExerciseEntry[] | null = null;

/** Every exercise in the library, in the sheet's order. */
export function allExercises(): readonly ExerciseEntry[] {
  if (!cache) cache = EXERCISE_ROWS.map(toEntry);
  return cache;
}

export function getExercise(id: string): ExerciseEntry | null {
  return allExercises().find((e) => e.id === id) ?? null;
}

/** The Movement Lab idea for a library exercise, from its lab id ("ex-<exercise id>"). */
export function exerciseIdea(ideaId: string): MovementIdea | null {
  if (!ideaId.startsWith(EXERCISE_IDEA_PREFIX)) return null;
  return getExercise(ideaId.slice(EXERCISE_IDEA_PREFIX.length))?.camera.idea ?? null;
}

/** Lab grade link for an exercise. */
export function gradeHref(entry: ExerciseEntry): Route {
  return `/app/grade/movement-lab?idea=${encodeURIComponent(entry.camera.idea.id)}` as Route;
}

/** The group line shown under a name, e.g. "Push, horizontal". */
export function groupLabel(entry: ExerciseEntry): string {
  return entry.subgroup ? `${entry.group}, ${entry.subgroup.toLowerCase()}` : entry.group;
}

export interface LibraryFilter {
  query?: string;
  category?: ExerciseCategoryId | null;
  level?: ExerciseLevel | null;
  intent?: ExerciseIntent | null;
  fit?: CameraFit | null;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Exercises matching every filter that's set. The query matches name or group words. */
export function filterExercises(filter: LibraryFilter, list: readonly ExerciseEntry[] = allExercises()): ExerciseEntry[] {
  const words = norm(filter.query ?? "").split(" ").filter(Boolean);
  return list.filter((e) => {
    if (filter.category && e.category !== filter.category) return false;
    if (filter.level && e.level !== filter.level) return false;
    if (filter.intent && !e.intents.includes(filter.intent)) return false;
    if (filter.fit && e.camera.fit !== filter.fit) return false;
    if (words.length) {
      const hay = norm(`${e.name} ${e.group} ${e.subgroup ?? ""} ${CATEGORY_LABELS[e.category]}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}
