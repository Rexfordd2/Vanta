/** What a solo athlete can reach, decided on the server from switches and the age band. */
export interface SoloAccess {
  /** Movement Lab (its switch, adults only). */
  movementLab: boolean;
  /** Arcade, Just Lift and the metronome (the game mode switch). */
  arcade: boolean;
}

export const SOLO_LINKS = {
  setup: "/app/start",
  upload: "/app/grade",
  music: "/app/metronome",
  arcade: "/app/game-modes",
} as const;
