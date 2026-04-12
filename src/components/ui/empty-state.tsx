import type { Route } from "next";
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
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "py-8 px-4" : "py-16 px-6",
        "border border-dashed border-vanta-steel rounded-sm",
        className
      )}
    >
      {icon && (
        <div className="text-vanta-iron mb-4 opacity-60">{icon}</div>
      )}
      <p
        className={cn(
          "text-vanta-ash font-medium",
          compact ? "text-sm" : "text-base"
        )}
      >
        {title}
      </p>
      {description && (
        <p
          className={cn(
            "text-vanta-smoke mt-1.5 max-w-xs",
            compact ? "text-xs" : "text-sm"
          )}
        >
          {description}
        </p>
      )}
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
