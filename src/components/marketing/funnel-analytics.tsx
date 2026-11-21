"use client";

import Link from "next/link";
import { useEffect, useRef, type ComponentProps } from "react";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

/** Fires once per mount — landing / marketing first paint. */
export function LandingViewBeacon({ path = "/" }: { path?: string }) {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    track("landing_viewed", { path });
  }, [path]);
  return null;
}

/**
 * Fires checkout_completed once. Render it only after the server has confirmed
 * the Stripe session; an unverified success-page visit is not a conversion.
 */
export function CheckoutCompletedBeacon({
  planKey,
  stripeSessionId,
}: {
  planKey: string;
  stripeSessionId?: string;
}) {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    track("checkout_completed", {
      planKey,
      ...(stripeSessionId ? { stripeSessionId } : {}),
    });
  }, [planKey, stripeSessionId]);
  return null;
}

type BetaCtaLinkProps = ComponentProps<typeof Link> & {
  source: string;
};

/** Marketing CTA that records beta_cta_clicked before navigation. */
export function BetaCtaLink({ source, href, onClick, className, ...rest }: BetaCtaLinkProps) {
  return (
    <Link
      href={href}
      className={cn(className)}
      onClick={(e) => {
        track("beta_cta_clicked", {
          source,
          href: typeof href === "string" ? href : href.pathname ?? "/beta",
        });
        onClick?.(e);
      }}
      {...rest}
    />
  );
}
