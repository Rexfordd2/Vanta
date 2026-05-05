import { cn } from "@/lib/utils";
import type { HTMLAttributes, KeyboardEvent, MouseEvent } from "react";
import { focusRingClass } from "./button";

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
  onClick,
  onKeyDown,
  tabIndex,
  role,
  ...props
}: CardProps) {
  const activatable = Boolean(interactive && onClick);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (!activatable || event.defaultPrevented) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      (onClick as (e: MouseEvent<HTMLDivElement>) => void)(
        event as unknown as MouseEvent<HTMLDivElement>
      );
    }
  };

  return (
    <div
      {...props}
      className={cn(
        "rounded-sm border border-edge/85 bg-raised shadow-vanta-sm ring-1 ring-inset ring-white/[0.045] transition-[border-color,box-shadow,background-color] duration-vanta ease-vanta",
        elevated && "bg-depth shadow-vanta-md ring-white/[0.06]",
        !flush && "p-5 sm:p-6",
        interactive &&
          "cursor-pointer transition-[border-color,background-color,transform,box-shadow] duration-vanta ease-vanta hover:border-edge-strong hover:bg-depth hover:-translate-y-px hover:shadow-vanta-md active:translate-y-0 active:shadow-vanta-sm",
        activatable && focusRingClass,
        accentStyles[accent],
        className
      )}
      tabIndex={activatable ? (tabIndex ?? 0) : tabIndex}
      role={activatable ? (role ?? "button") : role}
      onClick={onClick}
      onKeyDown={activatable ? handleKeyDown : onKeyDown}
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
        "flex items-center justify-between pb-3.5 mb-3 border-b border-edge/60",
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
      className={cn("pt-3 mt-3 border-t border-edge/55", className)}
      {...props}
    >
      {children}
    </div>
  );
}
