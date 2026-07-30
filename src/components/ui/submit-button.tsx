"use client";

import { useFormStatus } from "react-dom";
import { Button } from "./button";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "destructive" | "coach";
type ButtonSize = "sm" | "md" | "lg";

interface SubmitButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  pendingLabel?: string;
}

/**
 * Drop-in replacement for <Button type="submit"> inside server-action forms.
 * Uses useFormStatus() to disable and show a pending label while the action runs.
 * Must be a client component; the parent page can remain a server component.
 */
export function SubmitButton({
  children,
  pendingLabel = "Please wait…",
  variant = "primary",
  size = "lg",
  fullWidth = true,
  className,
  disabled,
  ...props
}: SubmitButtonProps) {
  const { pending } = useFormStatus();
  const isDisabled = pending || Boolean(disabled);

  return (
    <Button
      type="submit"
      variant={variant}
      size={size}
      fullWidth={fullWidth}
      disabled={isDisabled}
      aria-disabled={isDisabled}
      aria-busy={pending}
      className={cn("relative", className)}
      {...props}
    >
      {pending ? (
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin"
            aria-hidden="true"
          />
          {pendingLabel}
        </span>
      ) : (
        children
      )}
    </Button>
  );
}
