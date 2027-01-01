"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { goalLabel, loadSoloProfile, movementLabHref, type SoloProfile } from "@/lib/solo/profile";
import { SOLO_LINKS, type SoloAccess } from "@/components/solo/solo-links";

interface Door {
  id: string;
  title: string;
  line: string;
  href: string;
}

/** The doors on a solo athlete's Today screen, best first. Upload is always there. */
export function soloDoors(access: SoloAccess, profile: SoloProfile | null): Door[] {
  const doors: Door[] = [];
  if (access.movementLab) {
    doors.push({
      id: "grade",
      title: "Grade a movement",
      line: profile ? `Drills for ${profile.sport.toLowerCase()} and anything else you film.` : "Film any movement and get a grade.",
      href: profile ? movementLabHref(profile.sport, null) : "/app/grade/movement-lab",
    });
  }
  if (access.arcade) {
    doors.push({ id: "music", title: "Train to music", line: "Lift and move on the beat.", href: SOLO_LINKS.music });
    doors.push({ id: "play", title: "Play", line: "Arcade games, streaks and your bests.", href: SOLO_LINKS.arcade });
  }
  doors.push({ id: "upload", title: "Upload a clip", line: "Score and cue for a full rep.", href: SOLO_LINKS.upload });
  return doors;
}

/**
 * Today for an athlete training on their own: set up in 3 taps if they
 * haven't, then three doors (grade, music, play) plus upload.
 */
export function SoloTodayHero({ access }: { access: SoloAccess }) {
  const [profile, setProfile] = useState<SoloProfile | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setProfile(loadSoloProfile());
    setLoaded(true);
  }, []);

  const doors = soloDoors(access, profile);

  return (
    <section
      className="relative overflow-hidden rounded-sm border border-edge-strong/55 bg-depth px-5 py-6 sm:px-7 sm:py-8"
      data-testid="solo-today"
    >
      <div className="space-y-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">Vanta · Solo</p>
        <h1 className="heading-page">Today</h1>
        {profile ? (
          <p className="text-lede" data-testid="solo-today-profile">
            Training for {profile.sport}. {goalLabel(profile.goal)}.
          </p>
        ) : (
          <p className="text-lede">Train on your own. Film it, get graded, beat your best.</p>
        )}
      </div>

      {loaded && !profile ? (
        <Link
          href={SOLO_LINKS.setup as Route}
          className={cn(linkButtonClasses({ variant: "primary", size: "lg" }), "mt-5 w-full sm:w-auto")}
          data-testid="solo-today-setup"
        >
          Set up in 3 taps
        </Link>
      ) : null}

      <ul className="mt-5 grid gap-2 sm:grid-cols-2" data-testid="solo-doors">
        {doors.map((door) => (
          <li key={door.id}>
            <Link
              href={door.href as Route}
              data-testid={`solo-door-${door.id}`}
              className={cn(
                focusRingClass,
                "flex items-center justify-between gap-3 rounded-sm border border-edge bg-depth/70 px-4 py-3",
                "transition-colors hover:border-signal-red/60"
              )}
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-fg">{door.title}</span>
                <span className="block text-xs text-fg-subtle">{door.line}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>

      {profile ? (
        <Link href={SOLO_LINKS.setup as Route} className={cn(focusRingClass, "mt-4 inline-block text-xs text-fg-subtle underline")}>
          Change sport, goal or music
        </Link>
      ) : null}
    </section>
  );
}

/**
 * For an athlete on a team: the team Today screen stays as it is, and this
 * card opens the same solo tools for training on their own between sessions.
 */
export function TrainOnMyOwnCard({ access }: { access: SoloAccess }) {
  const [profile, setProfile] = useState<SoloProfile | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setProfile(loadSoloProfile());
    setLoaded(true);
  }, []);

  const doors = soloDoors(access, profile);

  return (
    <section
      className="rounded-sm border border-edge bg-depth px-5 py-5 sm:px-7"
      data-testid="train-on-my-own"
      aria-labelledby="train-on-my-own-title"
    >
      <div className="space-y-1">
        <h2 id="train-on-my-own-title" className="text-base font-semibold text-fg">
          Train on my own
        </h2>
        {profile ? (
          <p className="text-sm text-fg-muted" data-testid="train-on-my-own-profile">
            Training for {profile.sport}. {goalLabel(profile.goal)}.
          </p>
        ) : (
          <p className="text-sm text-fg-muted">Get extra work in between team sessions. Film it, get graded, beat your best.</p>
        )}
      </div>

      {loaded && !profile ? (
        <Link
          href={SOLO_LINKS.setup as Route}
          className={cn(linkButtonClasses({ variant: "secondary", size: "sm" }), "mt-4 w-full sm:w-auto")}
          data-testid="train-on-my-own-setup"
        >
          Set up in 3 taps
        </Link>
      ) : null}

      <ul className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="train-on-my-own-doors">
        {doors.map((door) => (
          <li key={door.id}>
            <Link
              href={door.href as Route}
              data-testid={`train-door-${door.id}`}
              className={cn(
                focusRingClass,
                "flex items-center justify-between gap-3 rounded-sm border border-edge bg-depth/70 px-4 py-3",
                "transition-colors hover:border-signal-red/60"
              )}
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-fg">{door.title}</span>
                <span className="block text-xs text-fg-subtle">{door.line}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>

      {profile ? (
        <Link href={SOLO_LINKS.setup as Route} className={cn(focusRingClass, "mt-4 inline-block text-xs text-fg-subtle underline")}>
          Change sport, goal or music
        </Link>
      ) : null}
    </section>
  );
}
