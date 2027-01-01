import { cn } from "@/lib/utils";
import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "destructive" | "coach";
type ButtonSize = "sm" | "md" | "lg" | "xl";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-signal-red-fill text-white font-semibold border border-signal-red/95 ring-1 ring-inset ring-white/[0.06] shadow-[inset_0_1px_0_rgb(255_255_255/0.11),0_1px_2px_rgb(0_0_0/0.38),0_8px_22px_rgb(230_57_70/0.24)] hover:bg-signal-red-fill/90 hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.09),0_2px_5px_rgb(0_0_0/0.38),0_12px_32px_rgb(230_57_70/0.3)] active:bg-signal-red-fill/80 active:translate-y-px active:shadow-vanta-sm",
  secondary:
    "bg-raised text-fg-muted border border-edge/95 shadow-vanta-inset ring-1 ring-inset ring-white/[0.04] hover:border-edge-strong hover:text-fg hover:shadow-vanta-sm active:translate-y-[0.5px]",
  ghost:
    "bg-transparent text-fg-muted border border-transparent hover:text-fg hover:border-edge hover:bg-raised/35 active:bg-raised/20",
  danger:
    "bg-signal-red/10 text-signal-red border border-signal-red/35 hover:bg-signal-red/18 hover:border-signal-red/45 shadow-vanta-inset active:translate-y-[0.5px]",
  /** Alias for `danger` — outline destructive affordance */
  destructive:
    "bg-signal-red/10 text-signal-red border border-signal-red/35 hover:bg-signal-red/18 hover:border-signal-red/45 shadow-vanta-inset active:translate-y-[0.5px]",
  coach:
    "bg-signal-blue/10 text-signal-blue border border-signal-blue/35 hover:bg-signal-blue/[0.17] hover:shadow-vanta-sm active:translate-y-[0.5px]",
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-5 py-2.5 text-sm",
  lg: "px-7 py-3.5 text-sm",
  /** Marketing landing sections — matches legacy hero CTAs */
  xl: "px-8 py-4 text-sm",
};

/** Shared keyboard focus ring for buttons, Links, and custom controls */
export const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/90 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:duration-vanta-fast focus-visible:ease-vanta";

const linkChromeBase =
  "inline-flex items-center justify-center gap-2 font-mono uppercase tracking-[0.12em] rounded-sm transition-[color,background-color,border-color,transform,box-shadow] duration-vanta ease-vanta disabled:opacity-[0.52] disabled:cursor-not-allowed disabled:active:translate-y-0";

/**
 * Next.js `<Link>` styled as a Button (avoids invalid `<a><button></button></a>`).
 */
export function linkButtonClasses(options?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}): string {
  const variant = options?.variant ?? "secondary";
  const size = options?.size ?? "md";
  return cn(
    linkChromeBase,
    focusRingClass,
    variantStyles[variant],
    sizeStyles[size],
    options?.fullWidth && "w-full",
    options?.className
  );
}

/** Primary CTA sizing for marketing `/beta` hub link in sticky header (`px-4 py-2`). */
export function marketingHeaderBetaCtaClasses(): string {
  return linkButtonClasses({
    variant: "primary",
    size: "sm",
    className: "px-4 py-2",
  });
}

/** Large landing CTAs (`/`, sample-breakdown footer) — red, bold caption. */
export function marketingHeroPrimaryLinkClasses(): string {
  return linkButtonClasses({
    variant: "primary",
    size: "xl",
    className: "font-bold",
  });
}

/** Large outlined secondary landing link. */
export function marketingHeroSecondaryLinkClasses(): string {
  return linkButtonClasses({ variant: "secondary", size: "xl" });
}

/**
 * Monotone marketing header/footer text links — consistent hover + keyboard focus.
 */
export function marketingTextLinkClasses(): string {
  return cn(
    "inline-flex items-center font-mono text-xs uppercase tracking-widest text-fg-muted transition-colors hover:text-fg",
    "rounded-sm focus-visible:outline-none",
    focusRingClass
  );
}

/** Brand wordmark link in marketing header — visible focus ring. */
export function marketingLogoLinkClasses(): string {
  return cn(
    "inline-flex items-center font-mono font-bold text-sm uppercase tracking-widest text-vanta-white",
    "rounded-sm focus-visible:outline-none",
    focusRingClass
  );
}

/** Primary red CTA styles for `<button>` (Stripe checkout, error boundary Try again). */
export function primaryCtaButtonClasses(options?: {
  size?: "compact" | "hero";
  className?: string;
}) {
  const size = options?.size ?? "hero";
  const sizeClass =
    size === "hero"
      ? "px-8 py-4 text-sm font-bold"
      : "px-6 py-3 text-xs font-bold";
  return cn(
    linkChromeBase,
    focusRingClass,
    variantStyles.primary,
    sizeClass,
    options?.className
  );
}

/** Secondary outline CTA for `<button>` (pairs with primary in error boundary). */
export function secondaryCtaButtonClasses(options?: {
  size?: "compact" | "hero";
  className?: string;
}) {
  const size = options?.size ?? "compact";
  const sizeClass =
    size === "hero" ? sizeStyles.xl : "px-6 py-3 text-xs";
  return cn(
    linkChromeBase,
    focusRingClass,
    variantStyles.secondary,
    sizeClass,
    options?.className
  );
}

export function Button({
  variant = "secondary",
  size = "md",
  fullWidth = false,
  className,
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        linkChromeBase,
        focusRingClass,
        variantStyles[variant],
        sizeStyles[size],
        fullWidth && "w-full",
        className
      )}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
}
