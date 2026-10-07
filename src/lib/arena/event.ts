import { arenaEventShareCard, type ArenaEventShareCard } from "@/lib/arena/event-ui";

export * from "./event-ui";

export function arenaEventShareFromCode(
  shortCode: string,
  shareUrl: string
): ArenaEventShareCard {
  return arenaEventShareCard(shortCode, shareUrl);
}
