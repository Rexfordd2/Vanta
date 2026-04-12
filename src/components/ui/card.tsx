import { cn } from "@/lib/utils";
import type { HTMLAttributes } from "react";

type CardAccent = "none" | "red" | "green" | "amber" | "blue";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Visual accent — a colored left border stripe */
  accent?: CardAccent;
  /** Hover/pointer interaction styles */
  interactive?: boolean;
  /** Slightly elevated surface */
  elevated?: boolean;
  /** Remove all padding (manage padding in children) */
  flush?: boolean;
}

const accentStyles: Record<CardAccent, string> = {
  none: "",
  red: "border-l-2 border-l-signal-red",
  green: "border-l-2 border-l-signal-green",
  amber: "border-l-2 border-l-signal-amber",
  blue: "border-l-2 border-l-signal-blue",
};

export function Card({
  accent = "none",
  interactive = false,
  elevated = false,
  flush = false,
  className,
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        "border border-vanta-steel rounded-sm",
        elevated ? "bg-vanta-charcoal" : "bg-vanta-obsidian",
        !flush && "p-4",
        interactive &&
          "cursor-pointer hover:border-vanta-iron hover:bg-vanta-charcoal transition-colors",
        accentStyles[accent],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** Card header — optional section with label and actions */
export function CardHeader({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex items-center justify-between pb-3 mb-3 border-b border-vanta-steel",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** Card section — adds internal divider when stacking sections */
export function CardSection({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("pt-3 mt-3 border-t border-vanta-steel/50", className)}
      {...props}
    >
      {children}
    </div>
  );
}
