"use client";

import type { Route } from "next";
import Link from "next/link";
import { useId } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import { Home, Video, Target, TrendingUp, Settings, Timer } from "lucide-react";
import { isAthleteNavItemActive } from "@/components/nav/athlete-route-active";
import { isArenaDisplayPath } from "@/lib/arena/party-ui";
import { focusRingClass } from "@/components/ui/button";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const BASE_NAV_ITEMS: NavItem[] = [
  {
    label: BRAND.nav.athlete.home,
    href: "/app",
    icon: Home,
  },
  {
    label: BRAND.nav.athlete.grade,
    href: "/app/grade",
    icon: Video,
  },
  {
    label: BRAND.nav.athlete.progress,
    href: "/app/progress",
    icon: TrendingUp,
  },
];

/**
 * AthleteNav — fixed bottom tab bar for the athlete shell.
 *
 * Tabs: Today, Grade, History. When {@link FLAGS.gameMode} is on, inserts the
 * athlete-directed Arcade hub (/app/game-modes) between Grade and History.
 * Arena social play (/app/arena) lives inside that hub and keeps the Arcade tab active.
 * Coach-assigned Vanta Trials remains a separate correction loop. Metronome stays on /app/metronome
 * as a visible header control (same weight as Settings), not a mystery menu.
 */
export function AthleteNav() {
  const pathname = usePathname();
  if (isArenaDisplayPath(pathname)) return null;
  const gm = FLAGS.gameMode;
  const navItems = gm
    ? [
        BASE_NAV_ITEMS[0],
        BASE_NAV_ITEMS[1],
        {
          label: BRAND.nav.athlete.trials,
          href: "/app/game-modes",
          icon: Target,
        } satisfies NavItem,
        BASE_NAV_ITEMS[2],
      ]
    : BASE_NAV_ITEMS;

  return (
    <nav
      className="fixed bottom-0 inset-x-0 z-50 border-t border-edge/60 bg-canvas/98 shadow-[0_-8px_32px_-12px_rgb(0_0_0/0.65)] backdrop-blur-[2px] safe-area-bottom supports-[backdrop-filter]:bg-canvas/90"
      aria-label="Athlete navigation"
    >
      <div className="app-athlete-track">
        <div className="flex min-h-[4rem] items-stretch justify-around py-2.5">
          {navItems.map((item) => {
            const active = isAthleteNavItemActive(pathname, item.href, gm);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href as Route}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-[52px] min-w-0 max-w-[6.75rem] flex-1 flex-col items-center justify-center gap-1.5 rounded-sm px-2 py-2",
                  "transition-[color,background-color,box-shadow,transform] duration-vanta ease-vanta",
                  focusRingClass,
                  active &&
                    "translate-y-0 bg-depth text-fg shadow-vanta-inset ring-1 ring-edge/60",
                  !active &&
                    "text-fg-subtle hover:bg-raised/50 hover:text-fg-muted active:scale-[0.98]"
                )}
              >
                <Icon
                  className={cn("size-[1.375rem] shrink-0", active && "text-signal-red")}
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span
                  className={cn(
                    "text-[10px] font-mono uppercase tracking-[0.14em] leading-tight text-center line-clamp-2",
                    active ? "text-fg" : "text-fg-subtle"
                  )}
                >
                  {item.label}
                </span>
                {active && (
                  <span
                    className="pointer-events-none absolute bottom-2 left-1/2 z-10 h-0.5 w-6 -translate-x-1/2 rounded-full bg-signal-red shadow-[0_0_12px_rgb(230_57_70/0.45)]"
                    aria-hidden
                  />
                )}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

/**
 * AthleteHeader — top bar for the athlete shell.
 * Left: logo or back affordance; center: optional title; right: optional metronome (game mode),
 * optional action slot, settings.
 */
export function AthleteHeader({
  title,
  back,
  action,
}: {
  title?: string;
  back?: { href: Route; label?: string };
  action?: React.ReactNode;
}) {
  const pathname = usePathname();
  const titleId = useId();
  const onMetronome = pathname.startsWith("/app/metronome");
  const showMetronomeShortcut = FLAGS.gameMode && !onMetronome;

  return (
    <header
      className="sticky top-0 z-40 border-b border-edge/55 bg-canvas/95 backdrop-blur-[3px] supports-[backdrop-filter]:bg-canvas/88 shadow-[0_1px_0_rgb(245_245_245/0.04)]"
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : `${BRAND.name} athlete app`}
    >
      <div className="app-athlete-track flex min-h-[3.5rem] items-center justify-between sm:min-h-14">
        {back ? (
          <Link
            href={back.href}
            aria-label={back.label ? `Back: ${back.label}` : "Back"}
            className={cn(
              "flex items-center gap-1.5 rounded-sm px-1 text-sm font-mono text-fg-muted",
              "max-sm:min-h-[2.75rem] max-sm:px-2 sm:px-0 sm:py-1",
              "transition-colors duration-vanta ease-vanta hover:text-fg",
              focusRingClass
            )}
          >
            <span className="text-base leading-none shrink-0" aria-hidden>
              ←
            </span>
            <span className="min-w-0 truncate">{back.label ?? "Back"}</span>
          </Link>
        ) : (
          <Link
            href={"/app" as Route}
            className={cn(
              "rounded-sm font-mono text-sm font-bold uppercase tracking-[0.14em] text-fg",
              focusRingClass
            )}
            aria-label={`${BRAND.name} home`}
          >
            {BRAND.name}
          </Link>
        )}

        {title ? (
          <h1
            id={titleId}
            className="pointer-events-none absolute left-1/2 top-1/2 m-0 max-w-[9rem] -translate-x-1/2 -translate-y-1/2 truncate text-center text-xs font-mono uppercase tracking-[0.12em] text-fg-muted sm:max-w-[12rem] sm:text-sm"
          >
            {title}
          </h1>
        ) : null}

        <div className="flex shrink-0 items-center gap-2">
          {showMetronomeShortcut && (
            <Link
              href="/app/metronome"
              aria-label={`Metronome — ${BRAND.nav.athlete.trials}`}
              title="Metronome"
              className={cn(
                "touch-target-icon rounded-sm border border-edge bg-depth shadow-vanta-inset",
                "text-fg-muted transition-[color,box-shadow,border-color] duration-vanta ease-vanta hover:border-edge-strong hover:text-fg",
                focusRingClass
              )}
            >
              <Timer className="size-[1.125rem] shrink-0" strokeWidth={1.75} aria-hidden />
            </Link>
          )}
          {action}
          <Link
            href={"/app/settings" as Route}
            aria-label="Settings"
            className={cn(
              "touch-target-icon rounded-sm border border-edge bg-depth shadow-vanta-inset",
              "text-fg-muted transition-[color,background-color,border-color] duration-vanta ease-vanta hover:border-edge-strong hover:text-fg",
              focusRingClass
            )}
          >
            <Settings className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          </Link>
        </div>
      </div>
    </header>
  );
}
