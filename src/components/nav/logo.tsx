import type { Route } from "next";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import Link from "next/link";

interface LogoProps {
  /** Where clicking the logo navigates */
  href?: Route;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const sizeStyles = {
  sm: "text-sm tracking-[0.2em]",
  md: "text-base tracking-[0.25em]",
  lg: "text-xl tracking-[0.3em]",
};

/**
 * Vanta wordmark — monospace, uppercase, sharp.
 * Use `href` prop to control navigation target.
 */
export function Logo({ href = "/", size = "md", className }: LogoProps) {
  const wordmark = (
    <span
      className={cn(
        "font-mono font-bold uppercase text-vanta-white",
        sizeStyles[size],
        className
      )}
    >
      {BRAND.name}
    </span>
  );

  if (!href) return wordmark;

  return (
    <Link href={href} className="inline-flex items-center">
      {wordmark}
    </Link>
  );
}
