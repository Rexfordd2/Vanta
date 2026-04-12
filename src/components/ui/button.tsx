import { cn } from "@/lib/utils";
import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "coach";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-signal-red text-vanta-white border border-signal-red hover:bg-signal-red/85 active:bg-signal-red/70",
  secondary:
    "bg-transparent text-vanta-ash border border-vanta-steel hover:border-vanta-ash hover:text-vanta-white",
  ghost:
    "bg-transparent text-vanta-smoke border border-transparent hover:text-vanta-ash hover:border-vanta-steel",
  danger:
    "bg-signal-red/10 text-signal-red border border-signal-red/30 hover:bg-signal-red/20",
  coach:
    "bg-signal-blue/10 text-signal-blue border border-signal-blue/30 hover:bg-signal-blue/20",
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-5 py-2.5 text-sm",
  lg: "px-7 py-3.5 text-sm",
};

const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black";

/**
 * Next.js `<Link>` styled as a Button (avoids invalid `<a><button></button></a>`).
 */
export function linkButtonClasses(options?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}): string {
  const variant = options?.variant ?? "secondary";
  const size = options?.size ?? "md";
  return cn(
    "inline-flex items-center justify-center gap-2",
    "font-mono uppercase tracking-widest",
    "rounded-sm transition-colors",
    "disabled:opacity-40 disabled:cursor-not-allowed",
    focusRingClass,
    variantStyles[variant],
    sizeStyles[size],
    options?.fullWidth && "w-full"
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
        "inline-flex items-center justify-center gap-2",
        "font-mono uppercase tracking-widest",
        "rounded-sm transition-colors",
        "disabled:opacity-40 disabled:cursor-not-allowed",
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
