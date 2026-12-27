import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { focusRingClass } from "@/components/ui/button";
import {
  listComingArenaGames,
  listLiveArenaGames,
  type ArenaFeaturedGame,
} from "@/lib/arena/featured-games";
import { cn } from "@/lib/utils";

function LiveGameCard({ game }: { game: ArenaFeaturedGame }) {
  if (!game.href) return null;
  return (
    <Link
      href={game.href}
      className={cn("block", focusRingClass)}
      aria-label={`Play ${game.name}`}
    >
      <Card flush interactive className="h-full">
        <div className="flex h-full flex-col justify-between p-4 sm:p-5">
          <div>
            <p className="font-mono text-base font-semibold uppercase tracking-[0.12em] text-fg">
              {game.name}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">{game.summary}</p>
          </div>
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-signal-red">
            Play
          </p>
        </div>
      </Card>
    </Link>
  );
}

function ComingGameCard({ game }: { game: ArenaFeaturedGame }) {
  return (
    <Card flush className="h-full border-edge/70 bg-depth/55 opacity-90">
      <div className="flex h-full flex-col justify-between p-4 sm:p-5">
        <div>
          <div className="flex items-start justify-between gap-3">
            <p className="font-mono text-sm font-semibold uppercase tracking-[0.12em] text-fg-muted">
              {game.name}
            </p>
            <Badge variant="pending">Coming next</Badge>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-fg-subtle">{game.summary}</p>
        </div>
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
          Not live
        </p>
      </div>
    </Card>
  );
}

export function ArenaFeaturedGames({
  showComing = false,
  adultBetaGames = [],
}: {
  showComing?: boolean;
  /** Adults-only beta games; the page passes these only to athletes 18 and over. */
  adultBetaGames?: ArenaFeaturedGame[];
}) {
  const live = listLiveArenaGames();
  const coming = showComing ? listComingArenaGames() : [];

  return (
    <section aria-labelledby="arena-featured-games" className="space-y-3">
      <h2
        id="arena-featured-games"
        className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle"
      >
        Games
      </h2>
      <div className="grid grid-cols-1 gap-3">
        {live.map((game) => (
          <LiveGameCard key={game.slug} game={game} />
        ))}
        {adultBetaGames.map((game) => (
          <LiveGameCard key={game.slug} game={game} />
        ))}
        {coming.map((game) => (
          <ComingGameCard key={game.slug} game={game} />
        ))}
      </div>
    </section>
  );
}
