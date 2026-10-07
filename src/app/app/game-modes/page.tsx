import { redirect } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { ARCADE_SPONSORED_EVENT_DEFINITIONS } from "@/config/arcade-sponsored-events";
import { GameModesHubScreen } from "@/components/game-modes/game-mode-screens";
import { listPrizeFloorSponsoredEvents } from "@/lib/game/arcade-sponsored-events";

export const metadata = { title: "Vanta Arcade" };

export default function GameModesHubPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }

  const sponsoredEvents = listPrizeFloorSponsoredEvents(
    ARCADE_SPONSORED_EVENT_DEFINITIONS
  );

  return <GameModesHubScreen sponsoredEvents={sponsoredEvents} />;
}
