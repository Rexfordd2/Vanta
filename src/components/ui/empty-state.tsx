import type { Route } from "next";
import { useId } from "react";
import { cn } from "@/lib/utils";
import { Button, linkButtonClasses } from "./button";
import Link from "next/link";

interface EmptyStateAction {
  label: string;
  href?: Route;
  onClick?: () => void;
}

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: EmptyStateAction;
  /** Icon or visual element above the title */
  icon?: React.ReactNode;
  /** Compact variant for use inside cards */
  compact?: boolean;
  className?: string;
}

/**
 * EmptyState — standardized empty section placeholder.
 * Used for no-data states throughout the app.
 * Design: minimal, informative, never playful.
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
  compact = false,
  className,
}: EmptyStateProps) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <div
      role="status"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={cn(
        "flex flex-col items-center justify-center rounded-sm border border-dashed border-edge-strong/65 border-l-[3px] border-l-solid border-l-signal-red/48 bg-depth/55 text-center shadow-vanta-inset animate-vanta-reveal",
        compact ? "py-12 px-5" : "py-14 px-6 sm:px-8 sm:py-16",
        className
      )}
    >
      {icon ? (
        <div className="mb-5 text-fg-muted opacity-80">{icon}</div>
      ) : null}
      <h2
        id={titleId}
        className={cn(
          "font-semibold text-fg",
          compact ? "text-sm" : "text-base"
        )}
      >
        {title}
      </h2>
      {description ? (
        <p
          id={descriptionId}
          className={cn(
            "mt-2 max-w-sm leading-relaxed text-fg-muted",
            compact ? "text-xs" : "text-sm"
          )}
        >
          {description}
        </p>
      ) : null}
      {action && (
        <div className="mt-5">
          {action.href ? (
            <Link
              href={action.href}
              className={linkButtonClasses({ variant: "secondary", size: "sm" })}
            >
              {action.label}
            </Link>
          ) : (
            <Button size="sm" variant="secondary" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
