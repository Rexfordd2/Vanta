import { cn } from "@/lib/utils";

type RingOffset = "canvas" | "depth" | "raised";

const ringOffsetClass: Record<RingOffset, string> = {
  canvas: "focus:ring-offset-canvas",
  depth: "focus:ring-offset-depth",
  raised: "focus:ring-offset-raised",
};

/**
 * Skip link for in-app shells — consistent focus ring and placement.
 */
export function SkipToContent({
  targetId = "main-content",
  ringOffset = "canvas",
  className,
}: {
  targetId?: string;
  ringOffset?: RingOffset;
  className?: string;
}) {
  return (
    <a
      href={`#${targetId}`}
      className={cn(
        "sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100]",
        "focus:rounded-sm focus:px-4 focus:py-2 focus:bg-raised focus:text-fg",
        "focus:outline-none focus:ring-2 focus:ring-signal-blue/80 focus:ring-offset-2",
        ringOffsetClass[ringOffset],
        className
      )}
    >
      Skip to main content
    </a>
  );
}
