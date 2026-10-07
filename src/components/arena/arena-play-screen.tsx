import type { Route } from "next";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { ArenaFeaturedGames } from "@/components/arena/arena-featured-games";
import { COPY } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";

export function ArenaPlayScreen() {
  return (
    <>
      <AthleteHeader
        title={COPY.arena.play.title}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-1">
          <h1 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
            {COPY.arena.play.title}
          </h1>
          <p className="text-sm text-fg-muted">{COPY.arena.play.detail}</p>
        </header>
        <ArenaFeaturedGames />
      </main>
    </>
  );
}
