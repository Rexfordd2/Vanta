import { redirect } from "next/navigation";
import type { Route } from "next";
import { FLAGS } from "@/config/feature-flags";
import { ARCADE_SPONSORED_EVENT_DEFINITIONS } from "@/config/arcade-sponsored-events";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { SponsoredEventDetail } from "@/components/game-modes/sponsored-event-surfaces";
import { getPublicSponsoredArcadeEvent } from "@/lib/game/arcade-sponsored-events";

interface Props {
  params: Promise<{ eventId: string }>;
}

export default async function SponsoredArcadeEventPage({ params }: Props) {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }

  const { eventId } = await params;
  const event = getPublicSponsoredArcadeEvent(
    ARCADE_SPONSORED_EVENT_DEFINITIONS,
    eventId
  );

  if (!event) {
    redirect("/app/game-modes" as Route);
  }

  return (
    <>
      <AthleteHeader
        title="Cash Board"
        back={{ href: "/app/game-modes" as Route, label: "Arcade" }}
      />
      <main className={athleteMainStack()}>
        <SponsoredEventDetail event={event} />
      </main>
    </>
  );
}
