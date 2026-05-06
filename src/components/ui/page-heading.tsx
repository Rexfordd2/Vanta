import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

/**
 * Standard product page heading — pairs with globals `.heading-page` scale.
 */
export function PageHeading({
  title,
  description,
  aside,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-10",
        className
      )}
    >
      <div className="min-w-0 space-y-2">
        <h1 className="heading-page">{title}</h1>
        {description ? (
          <p className="text-lede max-w-2xl">{description}</p>
        ) : null}
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </header>
  );
}
