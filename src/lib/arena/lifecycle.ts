import type { ArenaMatchStatus, ArenaPlayerJoinStatus } from "@/lib/arena/types";

const MATCH_TRANSITIONS: Record<ArenaMatchStatus, readonly ArenaMatchStatus[]> = {
  draft: ["draft", "open", "active", "cancelled"],
  open: ["open", "active", "cancelled"],
  active: ["active", "complete", "cancelled"],
  complete: ["complete"],
  cancelled: ["cancelled"],
};

const JOIN_TRANSITIONS: Record<
  ArenaPlayerJoinStatus,
  readonly ArenaPlayerJoinStatus[]
> = {
  invited: ["invited", "joined", "declined"],
  joined: ["joined", "forfeited"],
  declined: ["declined"],
  forfeited: ["forfeited"],
};

export function isAllowedArenaMatchTransition(
  from: ArenaMatchStatus,
  to: ArenaMatchStatus
): boolean {
  return MATCH_TRANSITIONS[from].includes(to);
}

export function isAllowedArenaJoinTransition(
  from: ArenaPlayerJoinStatus,
  to: ArenaPlayerJoinStatus
): boolean {
  return JOIN_TRANSITIONS[from].includes(to);
}

export function isTerminalArenaMatchStatus(status: ArenaMatchStatus): boolean {
  return status === "complete" || status === "cancelled";
}

export function canAcceptArenaResults(status: ArenaMatchStatus): boolean {
  return status === "open" || status === "active";
}
