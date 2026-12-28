import type { Route } from "next";
import {
  ARENA_RULES_VERSION,
  ARENA_SCORING_VERSION,
  type ArenaMatchType,
} from "@/lib/arena/types";
import type {
  ArenaGameDefinition,
  ArenaGameOption,
  ArenaHardwareAdapter,
  ArenaPackSlug,
} from "@/lib/arena/game-definition";
import { isArenaPackSlug, isArenaPartyGame } from "@/lib/arena/game-definition";
import { buildArenaComparableKey } from "@/lib/arena/result-validity";
import type { ArenaMeasurementClass } from "@/lib/arena/types";
import type { MovementId } from "@/types/movements";
import { liveMovementGamesEnabled } from "@/config/feature-flags";

const SOLO_AND_SOCIAL: readonly ArenaMatchType[] = [
  "solo",
  "async_duel",
  "live_duel",
  "group",
  "event",
];

const FLIGHT_ADAPTERS: readonly ArenaHardwareAdapter[] = [
  {
    id: "force_plate",
    label: "Force plate",
    fills: ["jump_height_cm"],
    measurementClass: "connected_hardware",
    available: false,
  },
  {
    id: "jump_mat",
    label: "Jump mat",
    fills: ["jump_height_cm"],
    measurementClass: "connected_hardware",
    available: false,
  },
];

const LAUNCH_ADAPTERS: readonly ArenaHardwareAdapter[] = [
  {
    id: "timing_gate",
    label: "Timing gate",
    fills: ["official_10yd_s"],
    measurementClass: "connected_hardware",
    available: false,
  },
  {
    id: "validated_multi_camera",
    label: "Validated multi-camera timing",
    fills: ["official_10yd_s"],
    measurementClass: "camera_verified",
    available: false,
  },
];

function option(
  id: string,
  label: string,
  detail: string,
  movementId: MovementId,
  exerciseType: string,
  challengeId: string,
  gameModeId: ArenaGameOption["gameModeId"],
  proxy = false
): ArenaGameOption {
  return { id, label, detail, movementId, exerciseType, challengeId, gameModeId, proxy };
}

export const ARENA_GAME_PACK: readonly ArenaGameDefinition[] = [
  {
    slug: "just-lift",
    name: "Just Lift",
    description: "Rhythm and clean-rep scoring on bodyweight or a working load.",
    instructions: "Choose a movement and objective. Upload a clip. Vanta scores only what the camera can see.",
    equipmentRequirement: "phone_camera",
    scoringModel: "just-lift-rhythm-and-scoreRep-proxy",
    scoringField: "mixed",
    measurementRequirements: ["camera clip", "rhythm and/or movement score"],
    comparableResultKeyParts: ["movement", "objective", "load", "bpm"],
    safetyConstraints: [
      "This is not a max-out.",
      "Use bodyweight or a working load you can repeat cleanly.",
    ],
    supportedMatchTypes: SOLO_AND_SOCIAL,
    availability: "live",
    href: "/app/arena/games/just-lift" as Route,
    hardwareAdapters: [],
    options: [],
    honestLimitations: [
      "Technique for squat, push-up, and lunge is a Phase-1 proxy, not a dedicated model.",
    ],
  },
  {
    slug: "perfect-rep",
    name: "Perfect Rep",
    description: "Highest-quality technically sound repetition.",
    instructions: "Pick a movement Vanta already grades. Record one rep. Your score is the canonical movement-analysis score — not a new technique model.",
    equipmentRequirement: "phone_camera",
    scoringModel: "scoreRep",
    scoringField: "movement",
    measurementRequirements: ["camera clip", "canonical movement score"],
    comparableResultKeyParts: ["movement"],
    safetyConstraints: [
      "One clean repetition. Do not chase a 1RM.",
    ],
    supportedMatchTypes: SOLO_AND_SOCIAL,
    availability: "live",
    href: "/app/arena/games/perfect-rep" as Route,
    hardwareAdapters: [],
    options: [
      option(
        "landing-mechanics",
        "Landing mechanics",
        "Canonical landing-mechanics score.",
        "landing-mechanics",
        "landing",
        "trial-deceleration-control",
        "athletic-trials"
      ),
      option(
        "basic-jump-takeoff",
        "Jump takeoff",
        "Canonical jump-takeoff score.",
        "basic-jump-takeoff",
        "jump",
        "trial-vertical-power",
        "athletic-trials"
      ),
      option(
        "first-step-acceleration",
        "First-step acceleration",
        "Canonical first-step score.",
        "first-step-acceleration",
        "sprint",
        "trial-first-step-explosion",
        "athletic-trials"
      ),
      option(
        "sprint-mechanics",
        "Sprint mechanics",
        "Canonical sprint-mechanics score.",
        "sprint-mechanics",
        "agility",
        "trial-reactive-agility",
        "athletic-trials"
      ),
      option(
        "squat",
        "Squat",
        "Uses the landing-mechanics proxy. Not a dedicated squat model.",
        "landing-mechanics",
        "squat",
        "just-lift-squat-tempo-control",
        "just-lift",
        true
      ),
    ],
    honestLimitations: [
      "Only the four Phase-1 movements have dedicated scoring profiles.",
      "This is not a perfect-squat model.",
    ],
  },
  {
    slug: "flight",
    name: "Flight",
    description: "Jump takeoff and landing mechanics the camera can actually see.",
    instructions: "Choose takeoff or landing. Record a jump. Score is that movement’s canonical score — not jump height.",
    equipmentRequirement: "phone_camera",
    scoringModel: "scoreRep",
    scoringField: "movement",
    measurementRequirements: ["camera clip", "takeoff or landing movement score"],
    comparableResultKeyParts: ["movement", "component"],
    safetyConstraints: [
      "Land softly. This is not a max vertical contest.",
    ],
    supportedMatchTypes: SOLO_AND_SOCIAL,
    availability: "live",
    href: "/app/arena/games/flight" as Route,
    hardwareAdapters: FLIGHT_ADAPTERS,
    options: [
      option(
        "takeoff",
        "Takeoff mechanics",
        "What Vanta already scores on jump takeoff.",
        "basic-jump-takeoff",
        "jump",
        "trial-vertical-power",
        "athletic-trials"
      ),
      option(
        "landing",
        "Landing mechanics",
        "What Vanta already scores on landing.",
        "landing-mechanics",
        "landing",
        "trial-deceleration-control",
        "athletic-trials"
      ),
    ],
    honestLimitations: [
      "Phone Flight does not report force-plate jump height.",
      "A future force plate or jump mat can fill jump height without rewriting this game.",
    ],
  },
  {
    slug: "launch",
    name: "Launch",
    description: "First-step and sprint mechanics.",
    instructions: "Choose first-step or sprint mechanics. Record the clip. Score is the canonical movement score — not a 10-yard time.",
    equipmentRequirement: "phone_camera",
    scoringModel: "scoreRep",
    scoringField: "movement",
    measurementRequirements: ["camera clip", "first-step or sprint movement score"],
    comparableResultKeyParts: ["movement", "component"],
    safetyConstraints: [
      "Build speed you can control. This is not a timed combine.",
    ],
    supportedMatchTypes: SOLO_AND_SOCIAL,
    availability: "live",
    href: "/app/arena/games/launch" as Route,
    hardwareAdapters: LAUNCH_ADAPTERS,
    options: [
      option(
        "first-step",
        "First-step mechanics",
        "Canonical first-step acceleration score.",
        "first-step-acceleration",
        "sprint",
        "trial-first-step-explosion",
        "athletic-trials"
      ),
      option(
        "sprint",
        "Sprint mechanics",
        "Canonical sprint-mechanics score.",
        "sprint-mechanics",
        "agility",
        "trial-reactive-agility",
        "athletic-trials"
      ),
    ],
    honestLimitations: [
      "Phone Launch does not claim an official 10-yard time.",
      "A future timing gate can fill official time without rewriting this game.",
    ],
  },
  {
    slug: "react",
    name: "React",
    description: "Phone reaction test. Local timing only.",
    instructions: "Wait for the signal. Tap as soon as it appears. Five rounds. False starts do not count. Your result is the median of valid rounds.",
    equipmentRequirement: "phone_only",
    scoringModel: "local_device_clock_median",
    scoringField: "react",
    measurementRequirements: ["on-device clock", "median of valid rounds"],
    comparableResultKeyParts: ["rounds"],
    safetyConstraints: [
      "Sit or stand still. This is a reaction test, not a max-effort sprint.",
    ],
    supportedMatchTypes: SOLO_AND_SOCIAL,
    availability: "live",
    href: "/app/arena/games/react" as Route,
    hardwareAdapters: [],
    options: [],
    honestLimitations: [
      "Timed on this phone. Not a lab timing gate.",
      "Network latency is not part of the score.",
    ],
  },
  {
    slug: "beat-drop",
    name: "Beat Drop",
    description: "Bodyweight movement to a beat.",
    instructions: "Pick squat, push-up, lunge, or jump. Match the beat. Rhythm is the contest score. Technique is shown only when a real measurement exists.",
    equipmentRequirement: "metronome_or_music",
    scoringModel: "just-lift-rhythm-and-scoreRep-proxy",
    scoringField: "rhythm",
    measurementRequirements: ["camera clip", "rhythm score"],
    comparableResultKeyParts: ["movement", "bpm"],
    safetyConstraints: [
      "Bodyweight only. Stay on a beat you can repeat cleanly.",
    ],
    supportedMatchTypes: SOLO_AND_SOCIAL,
    availability: "live",
    href: "/app/arena/games/beat-drop" as Route,
    hardwareAdapters: [],
    options: [
      option(
        "squat",
        "Squat",
        "Rhythm contest. Technique uses a landing-mechanics proxy.",
        "landing-mechanics",
        "squat",
        "just-lift-squat-tempo-control",
        "just-lift",
        true
      ),
      option(
        "push_up",
        "Push-up",
        "Rhythm contest. Technique uses a landing-mechanics proxy.",
        "landing-mechanics",
        "push_up",
        "just-lift-push-up-rhythm-test",
        "just-lift",
        true
      ),
      option(
        "lunge",
        "Lunge",
        "Rhythm contest. Technique uses a sprint-mechanics proxy.",
        "sprint-mechanics",
        "lunge",
        "just-lift-lunge-flow-challenge",
        "just-lift",
        true
      ),
      option(
        "jump",
        "Jump",
        "Rhythm contest. Takeoff uses the jump-takeoff profile.",
        "basic-jump-takeoff",
        "jump",
        "just-lift-explosive-jump-timing",
        "just-lift"
      ),
    ],
    honestLimitations: [
      "This is a rhythm contest, not a social arcade.",
      "Squat and push-up technique remain Phase-1 proxies.",
    ],
  },
  {
    slug: "collapse-runner",
    name: "Collapse Runner",
    description: "Escape a collapsing city with your whole body. Live camera, adults-only beta.",
    instructions:
      "Stand back until your shoulders and hips are in view, then hold still for a second. Lean or step left and right to change lanes, jump over low barriers and squat under falling beams. Sixty seconds, three lives.",
    equipmentRequirement: "phone_camera",
    scoringModel: "collapse-runner-course-check",
    scoringField: "points",
    measurementRequirements: ["live camera pose", "server course check"],
    comparableResultKeyParts: ["course", "seconds"],
    safetyConstraints: [
      "Clear a space about two steps wide and two steps deep before you start, with nothing overhead.",
      "Land softly with bent knees, and stop if anything hurts.",
    ],
    supportedMatchTypes: ["solo"],
    availability: liveMovementGamesEnabled() ? "live" : "hidden",
    href: "/app/arena/games/collapse-runner" as Route,
    hardwareAdapters: [],
    options: [],
    honestLimitations: [
      "Moves are read by this phone's camera in real time. Nothing is recorded, and no video or picture leaves the phone.",
      "Beta: runs save to your history as practice. They are not ranked and cannot be used in challenges.",
      "The phone reports each obstacle; the server checks the run against the course and timing, but cannot see the moves.",
    ],
    audience: "adults_beta",
  },
  {
    slug: "move-on-cue",
    name: "Move on Cue",
    description: "React with your whole body: step left, step right or jump on the signal. Live camera, adults-only beta.",
    instructions:
      "Stand back until your shoulders and hips are in view, then hold still for a second. Stand in the middle until the cue shows, then step left, step right or jump to match it as fast as you can. Six rounds. Moving early, the wrong way, or out of the camera's view does not count. Your result is the median of the rounds that count, as a camera-estimated response time.",
    equipmentRequirement: "phone_camera",
    scoringModel: "move-on-cue-median-first-move",
    scoringField: "react",
    measurementRequirements: ["live camera pose", "server round check"],
    comparableResultKeyParts: ["rounds", "input", "cues", "trial", "cueMode"],
    safetyConstraints: [
      "Clear a space about two steps wide, with nothing overhead.",
      "Small, quick moves are enough. Land softly and stop if anything hurts.",
    ],
    supportedMatchTypes: ["solo"],
    availability: liveMovementGamesEnabled() ? "live" : "hidden",
    href: "/app/arena/games/move-on-cue" as Route,
    hardwareAdapters: [],
    options: [],
    honestLimitations: [
      "Moves are read by this phone's camera in real time. Nothing is recorded, and no video or picture leaves the phone.",
      "The camera adds a little delay, so body times are slower than tap times and are kept on their own board. Times are camera estimates, not laboratory reaction times.",
      "Beta: sessions save to your history as practice. They are not ranked and cannot be used in challenges.",
    ],
    audience: "adults_beta",
  },
];

export function listArenaGamePack(): readonly ArenaGameDefinition[] {
  return ARENA_GAME_PACK;
}

/**
 * Live games for the shared lists (featured games, events, parties).
 * Adults-only beta games are left out; they show only to adults.
 */
export function listLiveArenaGamePack(): ArenaGameDefinition[] {
  return ARENA_GAME_PACK.filter(
    (game) => game.availability === "live" && game.href && game.audience !== "adults_beta"
  );
}

/** Live adults-only beta games, for athletes whose age band is 18_plus. */
export function listAdultBetaArenaGames(): ArenaGameDefinition[] {
  return ARENA_GAME_PACK.filter(
    (game) => game.availability === "live" && game.href && game.audience === "adults_beta"
  );
}

export function listArenaPartyGames(): ArenaGameDefinition[] {
  return listLiveArenaGamePack().filter((game) => isArenaPartyGame(game.slug));
}

export function getArenaGameDefinition(slug: string): ArenaGameDefinition | null {
  return ARENA_GAME_PACK.find((game) => game.slug === slug) ?? null;
}

export function isLiveArenaPackGame(slug: string): boolean {
  return getArenaGameDefinition(slug)?.availability === "live" && Boolean(getArenaGameDefinition(slug)?.href);
}

export function arenaPackGameHref(slug: string): Route | null {
  return getArenaGameDefinition(slug)?.href ?? null;
}

export function optionForArenaGame(
  slug: string,
  optionId: string
): ArenaGameOption | null {
  const game = getArenaGameDefinition(slug);
  if (!game) return null;
  return game.options.find((row) => row.id === optionId) ?? game.options[0] ?? null;
}

export function buildArenaPackComparableKey(input: {
  gameSlug: ArenaPackSlug;
  measurementClass: ArenaMeasurementClass;
  extra?: Record<string, string | number | null | undefined>;
}): string {
  return buildArenaComparableKey({
    gameSlug: input.gameSlug,
    rulesVersion: ARENA_RULES_VERSION,
    scoringVersion: ARENA_SCORING_VERSION,
    measurementClass: input.measurementClass,
    extra: input.extra,
  });
}

export function supportsArenaMatchType(
  slug: string,
  matchType: ArenaMatchType
): boolean {
  return getArenaGameDefinition(slug)?.supportedMatchTypes.includes(matchType) === true;
}

export function parseArenaPackSlug(value: string | null | undefined): ArenaPackSlug | null {
  if (!value || !isArenaPackSlug(value)) return null;
  return value;
}
