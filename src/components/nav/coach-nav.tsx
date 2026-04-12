"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCoachWorkspace } from "@/components/coach/coach-workspace-provider";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import {
  LayoutDashboard,
  Users,
  Eye,
  BarChart2,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Settings,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface CoachNavItem {
  label: string;
  href: Route;
  icon: React.ComponentType<{ className?: string }>;
  matchExact?: boolean;
  badge?: string | number;
}

const NAV_ITEMS: CoachNavItem[] = [
  {
    label: BRAND.nav.coach.dashboard,
    href: "/coach",
    icon: LayoutDashboard,
    matchExact: true,
  },
  {
    label: BRAND.nav.coach.athletes,
    href: "/coach/athletes",
    icon: Users,
  },
  {
    label: BRAND.nav.coach.review,
    href: "/coach/review",
    icon: Eye,
  },
  {
    label: BRAND.nav.coach.insights,
    href: "/coach/insights",
    icon: BarChart2,
  },
];

/**
 * CoachSidebar — collapsible left sidebar for the coach app shell.
 * Desktop-first: always visible on md+, hamburger on mobile.
 */
export function CoachSidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { dashboard } = useCoachWorkspace();
  const drawerRef = useRef<HTMLElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;

    const drawer = drawerRef.current;
    if (!drawer) return;

    const focusableSelectors =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const getFocusable = () =>
      Array.from(drawer.querySelectorAll<HTMLElement>(focusableSelectors));

    const firstFocusable = getFocusable()[0];
    firstFocusable?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        openButtonRef.current?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  function isActive(item: CoachNavItem) {
    if (item.matchExact) return pathname === item.href;
    return pathname.startsWith(item.href);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Logo + collapse toggle */}
      <div
        className={cn(
          "flex items-center h-16 px-4 border-b border-vanta-steel",
          collapsed ? "justify-center" : "justify-between"
        )}
      >
        {!collapsed && (
          <Link
            href="/coach"
            className="font-mono font-bold text-sm uppercase tracking-widest text-vanta-white rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
          >
            {BRAND.name}
          </Link>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="hidden md:flex p-1.5 text-vanta-smoke hover:text-vanta-white transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
        {/* Mobile close */}
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="md:hidden p-1.5 text-vanta-smoke hover:text-vanta-white rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        >
          <X className="w-4 h-4" aria-hidden />
        </button>
      </div>

      {/* Nav items */}
      <nav className="flex-1 py-4 overflow-y-auto" aria-label="Coach app">
        {NAV_ITEMS.map((item) => {
          const active = isActive(item);
          const Icon = item.icon;
          const badge =
            item.href === "/coach/review" && (dashboard?.pendingReviewCount ?? 0) > 0
              ? dashboard?.pendingReviewCount
              : item.badge;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              aria-current={active ? "page" : undefined}
              aria-label={collapsed ? item.label : undefined}
              className={cn(
                "flex items-center gap-3 mx-2 px-3 py-2.5 rounded-sm mb-0.5",
                "font-mono text-sm transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black",
                active
                  ? "bg-vanta-steel text-vanta-white"
                  : "text-vanta-smoke hover:text-vanta-ash hover:bg-vanta-charcoal",
                collapsed && "justify-center px-2"
              )}
            >
              <Icon
                className={cn(
                  "w-4 h-4 shrink-0",
                  active && "text-signal-blue"
                )}
                aria-hidden
              />
              {!collapsed && (
                <span className="truncate">{item.label}</span>
              )}
              {!collapsed && badge && (
                <span
                  className="ml-auto text-[10px] font-mono bg-signal-red/20 text-signal-red border border-signal-red/30 px-1.5 py-0.5 rounded-sm"
                  aria-label={`${badge} awaiting review`}
                >
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer — coach identity + settings link */}
      <div
        className={cn(
          "p-4 border-t border-vanta-steel",
          collapsed ? "flex flex-col items-center gap-2" : "flex items-center justify-between gap-2"
        )}
      >
        <div
          className={cn(
            "flex items-center gap-2 min-w-0",
            collapsed && "justify-center"
          )}
        >
          <div className="w-7 h-7 rounded-sm bg-signal-blue/20 border border-signal-blue/30 flex items-center justify-center shrink-0">
            <span className="text-signal-blue text-xs font-mono font-bold">
              C
            </span>
          </div>
          {!collapsed && (
            <div className="flex flex-col min-w-0">
              <span className="text-vanta-ash text-xs font-mono truncate">
                Coach
              </span>
              <span className="text-vanta-smoke text-[10px] font-mono">
                {BRAND.name}
              </span>
            </div>
          )}
        </div>
        <Link
          href={"/coach/settings" as Route}
          onClick={() => setMobileOpen(false)}
          aria-label="Settings"
          className="p-1.5 text-vanta-smoke hover:text-vanta-white transition-colors rounded-sm shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        >
          <Settings className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden md:flex flex-col bg-vanta-black border-r border-vanta-steel",
          "transition-all duration-200 shrink-0",
          collapsed ? "w-16" : "w-56"
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile: hamburger trigger */}
      <button
        ref={openButtonRef}
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-expanded={mobileOpen}
        aria-controls="coach-mobile-drawer"
        className={cn(
          "md:hidden fixed top-4 left-4 z-50",
          "p-2 bg-vanta-black border border-vanta-steel rounded-sm",
          "text-vanta-ash hover:text-vanta-white transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
        )}
        aria-label="Open navigation menu"
      >
        <Menu className="w-4 h-4" aria-hidden />
      </button>

      {/* Mobile: overlay drawer — rendered as a dialog for screen readers + focus trap */}
      {mobileOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 z-40 bg-vanta-black/80"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            id="coach-mobile-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="md:hidden fixed inset-y-0 left-0 z-50 w-56 bg-vanta-black border-r border-vanta-steel flex flex-col"
          >
            {sidebarContent}
          </aside>
        </>
      )}
    </>
  );
}

/**
 * CoachTopBar — page-level header inside the coach shell.
 * Shows current section title and optional actions.
 */
export function CoachTopBar({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between mb-8">
      <div>
        <h1 className="text-2xl font-bold text-vanta-white">{title}</h1>
        {subtitle && (
          <p className="text-vanta-smoke text-sm mt-1">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
