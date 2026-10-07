type ArenaDuelOutcome = "win" | "loss" | "tie";

export const ARENA_CHALLENGE_UI_STATUSES = [
  "sent",
  "accepted",
  "your_turn",
  "waiting",
  "complete",
  "expired",
  "cancelled",
] as const;
export type ArenaChallengeUiStatus = (typeof ARENA_CHALLENGE_UI_STATUSES)[number];

export function arenaChallengeOutcomeCopy(outcome: ArenaDuelOutcome | null): string {
  if (outcome === "win") return "You won";
  if (outcome === "loss") return "You lost";
  if (outcome === "tie") return "Tie";
  return "Challenge";
}

export function arenaChallengeStatusCopy(status: ArenaChallengeUiStatus): string {
  switch (status) {
    case "sent":
      return "Challenge sent";
    case "accepted":
      return "Accepted";
    case "your_turn":
      return "Your turn";
    case "waiting":
      return "Waiting on opponent";
    case "complete":
      return "Complete";
    case "expired":
      return "This challenge expired.";
    case "cancelled":
      return "This challenge is no longer active.";
  }
}

export function arenaRecentChallengeLine(input: {
  gameLabel: string;
  opponentLabel: string;
  uiStatus: ArenaChallengeUiStatus;
  outcome: ArenaDuelOutcome | "pending";
  myScore: number | null;
  opponentScore: number | null;
}): { title: string; detail: string } {
  const vs = `vs ${input.opponentLabel}`;
  if (input.uiStatus === "complete" || input.outcome !== "pending") {
    const mark =
      input.outcome === "win" ? "W" : input.outcome === "loss" ? "L" : input.outcome === "tie" ? "T" : "—";
    const scores =
      input.myScore != null && input.opponentScore != null
        ? ` · ${input.myScore}–${input.opponentScore}`
        : "";
    return { title: input.gameLabel, detail: `${vs} · ${mark}${scores}` };
  }
  return {
    title: input.gameLabel,
    detail: `${vs} · ${arenaChallengeStatusCopy(input.uiStatus)}`,
  };
}

export function formatChallengeScore(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return "—";
  return Number.isInteger(score)
    ? score.toLocaleString("en-US")
    : score.toLocaleString("en-US", { maximumFractionDigits: 1 });
}
