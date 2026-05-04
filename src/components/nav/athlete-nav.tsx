"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import { Home, Video, Target, TrendingUp, Settings } from "lucide-react";

interface NavItem {
  label: string;
  href: Route;
  icon: React.ComponentType<{ className?: string }>;
  /** Exact match or prefix match */
  matchExact?: boolean;
}

const BASE_NAV_ITEMS: NavItem[] = [
  {
    label: BRAND.nav.athlete.home,
    href: "/app",
    icon: Home,
    matchExact: true,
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
 * AthleteNav — fixed bottom tab bar for the athlete app shell.
 * Mobile-first. Four tabs: Home, Capture, Just Lift, Progress.
 */
export function AthleteNav() {
  const pathname = usePathname();
  const navItems = FLAGS.gameMode
    ? [
        ...BASE_NAV_ITEMS.slice(0, 2),
        {
          label: BRAND.nav.athlete.trials,
          href: "/app/trials",
          icon: Target,
        } satisfies NavItem,
        ...BASE_NAV_ITEMS.slice(2),
      ]
    : BASE_NAV_ITEMS;

  function isActive(item: NavItem) {
    if (item.matchExact) return pathname === item.href;
    // Treat /app/capture as matching /app/grade (redirect parity)
    if (item.href === "/app/grade" && pathname.startsWith("/app/capture")) return true;
    return pathname.startsWith(item.href);
  }

  return (
    <nav
      className="fixed bottom-0 inset-x-0 z-50 bg-vanta-black border-t border-vanta-steel safe-area-bottom"
      aria-label="Athlete app"
    >
      <div className="container-athlete">
        <div className="flex items-center justify-around py-2">
          {navItems.map((item) => {
            const active = isActive(item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex flex-col items-center gap-1 px-4 py-2 min-w-[64px]",
                  "rounded-sm transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black",
                  active
                    ? "text-vanta-white"
                    : "text-vanta-smoke hover:text-vanta-ash"
                )}
              >
                <Icon
                  className={cn(
                    "w-5 h-5",
                    active && "text-signal-red"
                  )}
                  aria-hidden
                />
                <span
                  className={cn(
                    "text-[9px] font-mono uppercase tracking-widest",
                    active ? "text-vanta-white" : "text-vanta-smoke"
                  )}
                >
                  {item.label}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-4 h-[2px] bg-signal-red" />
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
 * Shows logo on left, optional action/avatar on right.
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
  return (
    <header className="sticky top-0 z-40 bg-vanta-black border-b border-vanta-steel">
      <div className="container-athlete flex items-center justify-between h-14 px-4">
        {back ? (
          <Link
            href={back.href}
            aria-label={back.label ? `Back: ${back.label}` : "Back"}
            className="text-vanta-smoke hover:text-vanta-white transition-colors flex items-center gap-1.5 text-sm font-mono rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
          >
            <span className="text-base leading-none" aria-hidden>
              ←
            </span>
            <span>{back.label ?? "Back"}</span>
          </Link>
        ) : (
          <span className="font-mono font-bold text-sm uppercase tracking-widest text-vanta-white">
            {BRAND.name}
          </span>
        )}

        {title && !back && (
          <span className="absolute left-1/2 -translate-x-1/2 text-sm font-mono text-vanta-ash uppercase tracking-wider">
            {title}
          </span>
        )}

        <div className="flex items-center gap-3">
          {action}
          {!back && (
            <Link
              href={"/app/settings" as Route}
              aria-label="Settings"
              className="w-7 h-7 rounded-sm bg-vanta-steel flex items-center justify-center hover:bg-vanta-ash/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
            >
              <Settings className="w-3.5 h-3.5 text-vanta-ash" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
