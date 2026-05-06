"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCoachWorkspace } from "@/components/coach/coach-workspace-provider";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import { focusRingClass } from "@/components/ui/button";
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
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type SVGProps,
} from "react";

interface CoachNavItem {
  label: string;
  href: Route;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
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
    label: BRAND.nav.coach.roster,
    href: "/coach/athletes",
    icon: Users,
  },
  {
    label: BRAND.nav.coach.queue,
    href: "/coach/review",
    icon: Eye,
  },
  {
    label: BRAND.nav.coach.trends,
    href: "/coach/insights",
    icon: BarChart2,
  },
];

function CoachSidebarPanels({
  pathname,
  dashboard,
  condensed,
  mobileDrawer,
  setMobileOpen,
  onToggleCollapseDesktop,
}: {
  pathname: string;
  dashboard: ReturnType<typeof useCoachWorkspace>["dashboard"];
  condensed: boolean;
  mobileDrawer: boolean;
  setMobileOpen: (open: boolean) => void;
  onToggleCollapseDesktop: () => void;
}) {
  function isActive(item: CoachNavItem) {
    if (item.matchExact) return pathname === item.href;
    return pathname.startsWith(item.href);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "flex h-14 min-h-[3.5rem] shrink-0 items-center border-b border-edge px-3 shadow-vanta-inset sm:h-16 sm:px-4",
          condensed && !mobileDrawer ? "justify-center" : "justify-between gap-2"
        )}
      >
        {(!condensed || mobileDrawer) && (
          <Link
            href="/coach"
            onClick={() => setMobileOpen(false)}
            className={cn(
              "min-h-11 min-w-0 shrink truncate rounded-sm font-mono text-sm font-bold uppercase tracking-widest text-fg",
              focusRingClass
            )}
          >
            {BRAND.name}
          </Link>
        )}
        {condensed && !mobileDrawer ? (
          <span className="sr-only">{BRAND.name}</span>
        ) : null}
        <button
          type="button"
          onClick={onToggleCollapseDesktop}
          className={cn(
            "touch-target-icon hidden text-fg-subtle transition-colors duration-vanta ease-vanta hover:text-fg md:flex",
            focusRingClass
          )}
          aria-label={condensed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {condensed ? (
            <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden />
          ) : (
            <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className={cn(
            "touch-target-icon text-fg-subtle transition-colors duration-vanta ease-vanta hover:text-fg md:hidden",
            focusRingClass
          )}
        >
          <X className="size-5" strokeWidth={1.75} aria-hidden />
        </button>
      </div>

      <nav
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 sm:py-4"
        aria-label="Coach navigation"
      >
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
              aria-label={condensed ? item.label : undefined}
              className={cn(
                "mx-2 mb-1 flex min-h-[2.75rem] items-center gap-3 rounded-sm px-3 py-2.5 sm:py-3",
                "font-mono text-sm transition-[background-color,color,box-shadow,transform] duration-vanta ease-vanta",
                focusRingClass,
                active
                  ? "bg-depth text-fg shadow-vanta-inset ring-1 ring-signal-blue/35 ring-offset-0"
                  : "text-fg-subtle hover:bg-raised/80 hover:text-fg-muted hover:shadow-vanta-sm active:scale-[0.99]",
                condensed && "justify-center px-2"
              )}
            >
              <Icon
                className={cn("size-[1.125rem] shrink-0", active && "text-signal-blue")}
                strokeWidth={1.75}
                aria-hidden
              />
              {!condensed && <span className="min-w-0 truncate">{item.label}</span>}
              {!condensed && badge != null && badge !== "" ? (
                <span
                  className="ml-auto shrink-0 rounded-sm border border-signal-red/30 bg-signal-red/15 px-1.5 py-0.5 font-mono text-[10px] text-signal-red"
                  aria-label={`${badge} awaiting review`}
                >
                  {badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div
        className={cn(
          "safe-area-bottom shrink-0 border-t border-edge p-3 sm:p-4",
          condensed && !mobileDrawer
            ? "flex flex-col items-center gap-2"
            : "flex items-center justify-between gap-2"
        )}
      >
        <div
          className={cn(
            "flex min-w-0 items-center gap-2",
            condensed && !mobileDrawer && "justify-center"
          )}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-signal-blue/30 bg-signal-blue/20 sm:h-10 sm:w-10">
            <span className="font-mono text-xs font-bold text-signal-blue">C</span>
          </div>
          {(!condensed || mobileDrawer) && (
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-mono text-xs text-fg-muted">Coach</span>
              <span className="font-mono text-[10px] text-fg-subtle">{BRAND.name}</span>
            </div>
          )}
        </div>
        <Link
          href={"/coach/settings" as Route}
          onClick={() => setMobileOpen(false)}
          aria-label="Settings"
          className={cn(
            "touch-target-icon shrink-0 text-fg-subtle transition-colors duration-vanta ease-vanta hover:text-fg",
            focusRingClass
          )}
        >
          <Settings className="size-5" strokeWidth={1.75} aria-hidden />
        </Link>
      </div>
    </div>
  );
}

/**
 * CoachSidebar — collapsible left sidebar for the coach app shell.
 * Desktop-first: always visible on md+, overlay drawer on small screens (never icon-only).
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
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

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

  return (
    <>
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-edge/80 bg-canvas shadow-[4px_0_24px_-8px_rgb(0_0_0/0.5)] transition-[width,box-shadow] duration-vanta ease-vanta md:flex",
          collapsed ? "w-16" : "w-56"
        )}
      >
        <CoachSidebarPanels
          pathname={pathname}
          dashboard={dashboard}
          condensed={collapsed}
          mobileDrawer={false}
          setMobileOpen={setMobileOpen}
          onToggleCollapseDesktop={() => setCollapsed((c) => !c)}
        />
      </aside>

      <button
        ref={openButtonRef}
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-expanded={mobileOpen}
        aria-controls="coach-mobile-drawer"
        tabIndex={mobileOpen ? -1 : 0}
        className={cn(
          "touch-target-icon fixed z-[60] items-center justify-center rounded-sm border border-edge bg-raised shadow-vanta-sm transition-opacity duration-vanta ease-vanta md:hidden",
          "left-[max(1rem,calc(0.5rem+env(safe-area-inset-left,0px)))]",
          "top-[max(1rem,env(safe-area-inset-top,0px))]",
          "text-fg-muted hover:text-fg hover:shadow-vanta-md",
          focusRingClass,
          mobileOpen && "pointer-events-none opacity-0"
        )}
        aria-label="Open navigation menu"
      >
        <Menu className="size-5" strokeWidth={1.75} aria-hidden />
      </button>

      {mobileOpen ? (
        <>
          <button
            type="button"
            className="fixed inset-0 z-[55] bg-canvas/88 backdrop-blur-sm transition-opacity duration-vanta md:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          />
          <aside
            id="coach-mobile-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="fixed inset-y-0 left-0 z-[60] flex w-[min(20rem,calc(100vw-3rem))] max-w-[20rem] flex-col border-r border-edge bg-canvas shadow-vanta-md ring-1 ring-black/35 md:hidden"
          >
            <CoachSidebarPanels
              pathname={pathname}
              dashboard={dashboard}
              condensed={false}
              mobileDrawer
              setMobileOpen={setMobileOpen}
              onToggleCollapseDesktop={() => setCollapsed((c) => !c)}
            />
          </aside>
        </>
      ) : null}
    </>
  );
}

/** Single crumb — last item renders as current page text when href omitted. */
export type CoachCrumb = { label: string; href?: Route };

/**
 * CoachTopBar — page-level header inside the coach shell.
 * Shows optional breadcrumbs, section title, and optional actions.
 */
export function CoachTopBar({
  title,
  subtitle,
  actions,
  crumbs,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  crumbs?: CoachCrumb[];
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-edge/35 pb-5 max-md:max-w-[calc(100vw-4.5rem)] sm:max-w-none md:mb-9 md:flex-row md:items-start md:justify-between md:gap-8 md:pb-8">
      <div className="min-w-0 flex-1">
        {crumbs && crumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className="mb-1.5 flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-[10px] uppercase tracking-[0.12em] text-fg-subtle sm:text-[11px] sm:leading-normal"
          >
            {crumbs.map((crumb, i) => (
              <span key={`${crumb.label}-${i}`} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                {i > 0 && (
                  <span className="shrink-0 select-none text-edge-strong/70" aria-hidden>
                    /
                  </span>
                )}
                {crumb.href ? (
                  <Link
                    href={crumb.href}
                    className={cn(
                      "min-h-[2.75rem] max-w-[10rem] truncate rounded-sm px-1 py-1.5 text-fg-subtle transition-colors duration-vanta ease-vanta hover:text-fg sm:min-h-0 sm:py-0",
                      focusRingClass
                    )}
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="min-w-0 truncate text-fg-muted" aria-current="page">
                    {crumb.label}
                  </span>
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="heading-page">{title}</h1>
        {subtitle ? (
          <p className="text-lede mt-2 max-w-2xl md:mt-3">
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full min-w-0 flex-wrap gap-2 md:w-auto md:max-w-none md:justify-end">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
