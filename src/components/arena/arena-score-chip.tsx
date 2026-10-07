import { ScoreChip } from "@/components/ui/score-chip";
import {
  arenaScoreChipUsesHundredScale,
  formatArenaCompetitionScore,
} from "@/lib/arena/score-display";
import { cn } from "@/lib/utils";

type ArenaScoreChipSize = "xs" | "sm" | "md" | "lg" | "xl";

const unboundedSizeClass: Record<ArenaScoreChipSize, string> = {
  xs: "text-sm font-bold",
  sm: "text-base font-bold",
  md: "text-2xl font-bold",
  lg: "text-4xl font-bold",
  xl: "text-6xl font-bold",
};

export function ArenaScoreChip({
  score,
  gameSlug,
  size = "md",
  className,
}: {
  score: number;
  gameSlug?: string;
  size?: ArenaScoreChipSize;
  className?: string;
}) {
  const label = formatArenaCompetitionScore(score);
  if (arenaScoreChipUsesHundredScale(gameSlug, score)) {
    return (
      <span data-testid="arena-competition-score" data-arena-score={label}>
        <ScoreChip score={score} size={size} className={className} />
      </span>
    );
  }
  return (
    <span
      data-testid="arena-competition-score"
      data-arena-score={label}
      className={cn(
        "inline-flex items-center justify-center font-mono tabular-nums text-fg",
        unboundedSizeClass[size],
        className
      )}
    >
      {label}
    </span>
  );
}
