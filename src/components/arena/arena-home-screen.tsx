import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { ArenaFeaturedGames } from "@/components/arena/arena-featured-games";
import type { ArenaFeaturedGame } from "@/lib/arena/featured-games";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ArenaScoreChip } from "@/components/arena/arena-score-chip";
import { focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { COPY } from "@/config/brand";
import type { ArenaHomeSnapshot } from "@/lib/arena/home-snapshot";
import type { ArenaRecentMatchItem } from "@/app/app/arena-challenge-actions";
import type { ArenaRecentPartyItem } from "@/app/app/arena-party-actions";
import { arenaRecentChallengeLine } from "@/lib/arena/challenge-copy";
import { arenaRecentPartyLine } from "@/lib/arena/party-ui";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";

function formatAttemptWhen(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function PrimaryAction({
  href,
  title,
  detail,
  emphasis,
}: {
  href: Route;
  title: string;
  detail: string;
  emphasis?: boolean;
}) {
  return (
    <Link href={href} className={cn("block h-full", focusRingClass)}>
      <Card
        flush
        interactive
        accent={emphasis ? "red" : "none"}
        className="h-full min-h-[7.5rem]"
      >
        <div className="flex h-full flex-col justify-between p-4 sm:p-5">
          <p className="font-mono text-lg font-bold uppercase tracking-[0.16em] text-fg">
            {title}
          </p>
          <p className="mt-2 text-sm leading-snug text-fg-muted">{detail}</p>
        </div>
      </Card>
    </Link>
  );
}

function RecordTile({
  label,
  value,
  href,
}: {
  label: string;
  value: ReactNode;
  href?: Route;
}) {
  const body = (
    <div className="flex h-full flex-col justify-center rounded-sm border border-edge/55 bg-depth/50 px-3 py-3 text-center shadow-vanta-inset">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-fg-subtle">{label}</p>
      <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-fg">{value}</div>
    </div>
  );
  if (!href) return body;
  return (
    <Link href={href} className={cn("block h-full", focusRingClass)}>
      {body}
    </Link>
  );
}

function RecordsSnapshot({ snapshot }: { snapshot: ArenaHomeSnapshot }) {
  return (
    <section aria-labelledby="arena-my-records" className="space-y-3">
      <h2
        id="arena-my-records"
        className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle"
      >
        <Link
          href={"/app/arena/rankings" as Route}
          className={cn(
            "inline-flex min-h-11 items-center transition-colors duration-vanta ease-vanta hover:text-fg",
            focusRingClass
          )}
        >
          My Records
        </Link>
      </h2>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <RecordTile
          label="Strongest"
          href={snapshot.strongest?.href}
          value={
            snapshot.strongest ? (
              <span className="flex flex-col items-center gap-1">
                <ArenaScoreChip
                  score={snapshot.strongest.score}
                  gameSlug={snapshot.strongest.gameSlug}
                  size="xs"
                />
                <span className="line-clamp-1 text-[10px] font-normal uppercase tracking-[0.08em] text-fg-muted">
                  {snapshot.strongest.gameLabel}
                </span>
              </span>
            ) : (
              "—"
            )
          }
        />
        <RecordTile
          label="Latest"
          href={snapshot.latest?.href}
          value={
            snapshot.latest?.score != null ? (
              <span className="flex flex-col items-center gap-1">
                <ArenaScoreChip
                  score={snapshot.latest.score}
                  gameSlug={snapshot.latest.gameSlug}
                  size="xs"
                />
                <span className="line-clamp-1 text-[10px] font-normal uppercase tracking-[0.08em] text-fg-muted">
                  {snapshot.latest.gameLabel}
                </span>
              </span>
            ) : (
              "—"
            )
          }
        />
        <RecordTile label="This week" value={snapshot.attemptsThisWeek} />
      </div>
    </section>
  );
}

function RecentList({ snapshot }: { snapshot: ArenaHomeSnapshot }) {
  return (
    <section aria-labelledby="arena-recent" className="space-y-3">
      <h2
        id="arena-recent"
        className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle"
      >
        Recent
      </h2>
      <Card flush>
        <ul className="divide-y divide-edge/50">
          {snapshot.recent.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className={cn(
                  "flex items-center justify-between gap-3 px-4 py-3",
                  "transition-colors duration-vanta ease-vanta hover:bg-depth/70",
                  focusRingClass
                )}
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm uppercase tracking-[0.1em] text-fg">
                    {item.gameLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-subtle">{formatAttemptWhen(item.createdAt)}</p>
                </div>
                {item.score != null ? (
                  <ArenaScoreChip score={item.score} gameSlug={item.gameSlug} size="xs" />
                ) : (
                  <span className="font-mono text-xs uppercase tracking-[0.12em] text-fg-subtle">
                    —
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function RecentMatches({ matches }: { matches: ArenaRecentMatchItem[] }) {
  if (matches.length === 0) return null;
  return (
    <section aria-labelledby="arena-recent-matches" className="space-y-3">
      <h2
        id="arena-recent-matches"
        className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle"
      >
        Recent Matches
      </h2>
      <Card flush>
        <ul className="divide-y divide-edge/50">
          {matches.map((match) => (
            <li key={match.matchId}>
              <Link
                href={`/app/arena/match/${match.matchId}` as Route}
                className={cn(
                  "flex items-center justify-between gap-3 px-4 py-3",
                  "transition-colors duration-vanta ease-vanta hover:bg-depth/70",
                  focusRingClass
                )}
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm uppercase tracking-[0.1em] text-fg">
                    {arenaRecentChallengeLine(match).title}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-subtle">
                    {arenaRecentChallengeLine(match).detail}
                  </p>
                </div>
                {match.myScore != null ? (
                  <ArenaScoreChip
                    score={match.myScore}
                    gameSlug={match.gameSlug}
                    size="xs"
                  />
                ) : (
                  <span className="font-mono text-xs uppercase tracking-[0.12em] text-fg-subtle">
                    —
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function RecentParty({ items }: { items: ArenaRecentPartyItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="arena-recent-party" className="space-y-3">
      <h2
        id="arena-recent-party"
        className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle"
      >
        Recent Party
      </h2>
      <Card flush>
        <ul className="divide-y divide-edge/50">
          {items.map((item) => {
            const line = arenaRecentPartyLine(item);
            return (
              <li key={item.roomId}>
                <Link
                  href={`/app/arena/room/${item.roomId}` as Route}
                  className={cn(
                    "flex items-center justify-between gap-3 px-4 py-3",
                    "transition-colors duration-vanta ease-vanta hover:bg-depth/70",
                    focusRingClass
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-sm uppercase tracking-[0.1em] text-fg">
                      {line.title}
                    </p>
                    <p className="mt-0.5 text-xs text-fg-subtle">{line.detail}</p>
                  </div>
                  {item.myScore != null ? (
                    <ArenaScoreChip
                      score={item.myScore}
                      gameSlug={item.gameSlug}
                      size="xs"
                    />
                  ) : (
                    <span className="font-mono text-xs uppercase tracking-[0.12em] text-fg-subtle">
                      DNF
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

export function ArenaHomeScreen({
  snapshot,
  matches = [],
  partyResults = [],
  loadError,
  adultBetaGames = [],
}: {
  adultBetaGames?: ArenaFeaturedGame[];
  snapshot: ArenaHomeSnapshot;
  matches?: ArenaRecentMatchItem[];
  partyResults?: ArenaRecentPartyItem[];
  loadError?: string | null;
}) {
  return (
    <>
      <AthleteHeader back={{ href: "/app/game-modes" as Route, label: "Arcade" }} />
      <main className={athleteMainStack()}>
        <header className="animate-vanta-reveal space-y-2 pt-1">
          <h1 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg sm:text-4xl">
            {COPY.arena.title}
          </h1>
          <p className="text-sm text-fg-muted sm:text-base">{COPY.arena.subtitle}</p>
          <Link
            href={"/app/arena/rankings" as Route}
            className={cn(
              "inline-flex min-h-11 items-center font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle",
              "transition-colors duration-vanta ease-vanta hover:text-fg",
              focusRingClass
            )}
          >
            {COPY.arena.rankings.title}
          </Link>
        </header>

        <section
          aria-label="Arena actions"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <PrimaryAction
            href={"/app/arena/play" as Route}
            title={COPY.arena.play.title}
            detail={COPY.arena.play.detail}
            emphasis
          />
          <PrimaryAction
            href={"/app/arena/room/new" as Route}
            title={COPY.arena.playTogether.title}
            detail={COPY.arena.playTogether.detail}
          />
          <PrimaryAction
            href={"/app/arena/challenge" as Route}
            title={COPY.arena.challenge.title}
            detail={COPY.arena.challenge.detail}
          />
          <PrimaryAction
            href={"/app/arena/event" as Route}
            title={COPY.arena.event.title}
            detail={COPY.arena.event.detail}
          />
        </section>

        <section
          aria-label="Crews and season"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <PrimaryAction
            href={"/app/arena/crew" as Route}
            title={COPY.arena.crew.title}
            detail={COPY.arena.crew.detail}
          />
          <PrimaryAction
            href={"/app/arena/season" as Route}
            title={COPY.arena.season.title}
            detail={COPY.arena.season.detail}
          />
        </section>

        <ArenaFeaturedGames adultBetaGames={adultBetaGames} />

        {loadError ? (
          <Card flush className="border-signal-red/30">
            <div className="space-y-3 p-5">
              <p className="font-semibold text-fg">Could not load your board.</p>
              <p className="text-sm text-fg-subtle">{loadError}</p>
              <Link
                href={"/app/arena/play" as Route}
                className={linkButtonClasses({ variant: "secondary", size: "sm" })}
              >
                {COPY.arena.playCta}
              </Link>
            </div>
          </Card>
        ) : null}

        {!loadError ? <RecentMatches matches={matches} /> : null}
        {!loadError ? <RecentParty items={partyResults} /> : null}

        {!loadError && !snapshot.hasHistory && matches.length === 0 && partyResults.length === 0 ? (
          <EmptyState
            compact
            title={COPY.arena.emptyBoard}
            action={{ label: COPY.arena.playCta, href: "/app/arena/play" as Route }}
          />
        ) : null}

        {!loadError && snapshot.hasHistory ? (
          <>
            <RecordsSnapshot snapshot={snapshot} />
            <RecentList snapshot={snapshot} />
          </>
        ) : null}
      </main>
    </>
  );
}
