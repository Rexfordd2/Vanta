import { cn } from "@/lib/utils";

interface SkeletonProps {
  className?: string;
  /** Width as a Tailwind class or inline style */
  width?: string;
  /** Height as a Tailwind class or inline style */
  height?: string;
}

/**
 * Skeleton — pulsing placeholder block for loading states.
 * Design: Vanta-brand dark neutral, matches surface tokens.
 */
export function Skeleton({ className, width, height }: SkeletonProps) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-sm bg-vanta-steel/60",
        className
      )}
      style={{
        width: width && !width.startsWith("w-") ? width : undefined,
        height: height && !height.startsWith("h-") ? height : undefined,
      }}
      aria-hidden="true"
    />
  );
}

/** Multi-line text skeleton block */
export function SkeletonText({
  lines = 3,
  className,
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-hidden="true">
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={cn(
            "h-3",
            index === lines - 1 ? "w-3/5" : "w-full"
          )}
        />
      ))}
    </div>
  );
}

/** Rep score card skeleton */
export function SkeletonRepCard({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "surface rounded-sm border border-vanta-steel/60 p-4",
        className
      )}
      aria-hidden="true"
    >
      <div className="flex items-start gap-4">
        <Skeleton className="h-14 w-14 rounded-sm flex-shrink-0" />
        <div className="flex-1 flex flex-col gap-2">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
    </div>
  );
}

/** Athlete list row skeleton */
export function SkeletonAthleteRow({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-4 border-b border-vanta-steel/40 py-4",
        className
      )}
      aria-hidden="true"
    >
      <Skeleton className="h-9 w-9 rounded-full flex-shrink-0" />
      <div className="flex-1 flex flex-col gap-1.5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-3 w-40" />
      </div>
      <Skeleton className="h-8 w-16 rounded-sm" />
    </div>
  );
}

/** Dashboard stat card skeleton */
export function SkeletonStatCard({ className }: { className?: string }) {
  return (
    <div
      className={cn("surface rounded-sm border border-vanta-steel/60 p-5", className)}
      aria-hidden="true"
    >
      <Skeleton className="h-2.5 w-24 mb-3" />
      <Skeleton className="h-8 w-16 mb-2" />
      <Skeleton className="h-2.5 w-32" />
    </div>
  );
}

/** Full page loading skeleton */
export function SkeletonPage() {
  return (
    <div className="p-6 flex flex-col gap-6" aria-busy="true" aria-label="Loading…">
      <div className="flex items-center justify-between">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-8 w-24 rounded-sm" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonStatCard key={i} />
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <SkeletonAthleteRow key={i} />
        ))}
      </div>
    </div>
  );
}
