"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BRAND } from "@/config/brand";
import { marketingTextLinkClasses } from "@/components/ui/button";

/**
 * Desktop marketing sections — `aria-current="page"` mirrors athlete/coach shells.
 */
export function MarketingSectionsNav() {
  const pathname = usePathname();
  const navMuted = marketingTextLinkClasses();

  return (
    <nav
      className="hidden items-center gap-6 md:flex"
      aria-label="Marketing sections"
    >
      <Link
        href="/sample-breakdown"
        className={navMuted}
        aria-current={pathname === "/sample-breakdown" ? "page" : undefined}
      >
        {BRAND.nav.marketing.demo}
      </Link>
      <Link
        href="/privacy"
        className={navMuted}
        aria-current={pathname === "/privacy" ? "page" : undefined}
      >
        Privacy
      </Link>
      <Link
        href="/terms"
        className={navMuted}
        aria-current={pathname === "/terms" ? "page" : undefined}
      >
        Terms
      </Link>
      <Link
        href="/support"
        className={navMuted}
        aria-current={pathname === "/support" ? "page" : undefined}
      >
        Support
      </Link>
    </nav>
  );
}
