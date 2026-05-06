import { cn } from "@/lib/utils";
import { getScoreBand, SCORE_BAND_LABELS } from "@/types/scoring";

type ScoreChipSize = "xs" | "sm" | "md" | "lg" | "xl";

interface ScoreChipProps {
  score: number;
  size?: ScoreChipSize;
  /** Show the band label (e.g. "Developing") below/beside the number */
  showBand?: boolean;
  /** Override color — otherwise auto-derived from score */
  colorOverride?: string;
  className?: string;
}

function getScoreColor(score: number): string {
  if (score >= 90) return "text-signal-green";
  if (score >= 75) return "text-signal-blue";
  if (score >= 55) return "text-signal-amber";
  if (score >= 35) return "text-signal-amber";
  return "text-signal-red";
}

function getScoreBgColor(score: number): string {
  if (score >= 90) return "bg-signal-green/10 border-signal-green/32";
  if (score >= 75) return "bg-signal-blue/10 border-signal-blue/32";
  if (score >= 55) return "bg-signal-amber/10 border-signal-amber/32";
  if (score >= 35) return "bg-signal-amber/10 border-signal-amber/32";
  return "bg-signal-red/10 border-signal-red/32";
}

const sizeStyles: Record<ScoreChipSize, { number: string; container: string; band: string }> = {
  xs: {
    number: "text-sm font-bold",
    container: "px-1.5 py-0.5 border",
    band: "text-[9px]",
  },
  sm: {
    number: "text-base font-bold",
    container: "px-2 py-1 border",
    band: "text-[10px]",
  },
  md: {
    number: "text-2xl font-bold",
    container: "px-3 py-2 border",
    band: "text-xs",
  },
  lg: {
    number: "text-4xl font-bold",
    container: "px-4 py-3 border",
    band: "text-xs",
  },
  xl: {
    number: "text-6xl font-bold",
    container: "px-6 py-4 border",
    band: "text-sm",
  },
};

/**
 * ScoreChip — displays a movement score with semantic color coding.
 * Sizes range from xs (inline) to xl (hero display).
 * Color is auto-derived from score band; never shows a generic "athleticism score."
 */
export function ScoreChip({
  score,
  size = "md",
  showBand = false,
  className,
}: ScoreChipProps) {
  const band = getScoreBand(score);
  const styles = sizeStyles[size];
  const clamped = Math.max(0, Math.min(100, Math.round(score)));

  return (
    <div
      className={cn(
        "inline-flex flex-col items-center justify-center rounded-sm shadow-vanta-inset ring-1 ring-inset ring-white/[0.035]",
        "font-mono tabular-nums",
        getScoreBgColor(clamped),
        styles.container,
        className
      )}
    >
      <span className={cn(getScoreColor(clamped), styles.number)}>
        {clamped}
      </span>
      {showBand && (
        <span className={cn("mt-0.5 uppercase tracking-[0.12em] text-vanta-smoke", styles.band)}>
          {SCORE_BAND_LABELS[band]}
        </span>
      )}
    </div>
  );
}
