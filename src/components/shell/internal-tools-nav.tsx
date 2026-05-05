"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FLAGS } from "@/config/feature-flags";
import { cn } from "@/lib/utils";
import { focusRingClass } from "@/components/ui/button";

function internalNavLinkClasses(active: boolean) {
  return cn(
    "rounded-sm px-1 py-2 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors duration-vanta sm:px-1.5 sm:text-[11px]",
    focusRingClass,
    active ? "text-vanta-white" : "text-vanta-smoke hover:text-vanta-white"
  );
}

export function InternalToolsNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Internal tools"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:gap-x-6"
    >
      <Link
        href="/internal/dashboard"
        className={internalNavLinkClasses(pathname.startsWith("/internal/dashboard"))}
        aria-current={pathname.startsWith("/internal/dashboard") ? "page" : undefined}
      >
        Dashboard
      </Link>
      <Link
        href="/internal/readiness"
        className={internalNavLinkClasses(pathname.startsWith("/internal/readiness"))}
        aria-current={pathname.startsWith("/internal/readiness") ? "page" : undefined}
      >
        Readiness
      </Link>
      <Link
        href="/coach"
        className={internalNavLinkClasses(pathname.startsWith("/coach"))}
        aria-current={pathname.startsWith("/coach") ? "page" : undefined}
      >
        Coach app
      </Link>
      {FLAGS.demoMode ? (
        <Link
          href="/demo"
          className={internalNavLinkClasses(pathname.startsWith("/demo"))}
          aria-current={pathname.startsWith("/demo") ? "page" : undefined}
        >
          Demo showcase
        </Link>
      ) : (
        <span
          className="font-mono text-[10px] uppercase tracking-[0.14em] text-vanta-smoke/45 sm:text-[11px]"
          title="Enable NEXT_PUBLIC_DEMO_MODE=true to open the investor demo."
        >
          Demo off
        </span>
      )}
    </nav>
  );
}
