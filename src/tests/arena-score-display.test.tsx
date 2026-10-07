// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { ArenaScoreChip } from "@/components/arena/arena-score-chip";
import { ScoreChip } from "@/components/ui/score-chip";
import {
  arenaUsesHundredPointScoreDisplay,
  formatArenaCompetitionScore,
} from "@/lib/arena/score-display";

describe("arena competition score display", () => {
  it("renders an accepted React score of 774 as 774, not 100", () => {
    expect(formatArenaCompetitionScore(774)).toBe("774");
    expect(arenaUsesHundredPointScoreDisplay("react")).toBe(false);
    render(<ArenaScoreChip score={774} gameSlug="react" size="lg" />);
    expect(screen.getByTestId("arena-competition-score")).toHaveTextContent("774");
    expect(screen.queryByText("100")).not.toBeInTheDocument();
  });

  it("still displays a true 0–100 movement score correctly", () => {
    expect(formatArenaCompetitionScore(82)).toBe("82");
    expect(arenaUsesHundredPointScoreDisplay("just-lift")).toBe(true);
    expect(arenaUsesHundredPointScoreDisplay("perfect-rep")).toBe(true);
    const { rerender } = render(
      <ArenaScoreChip score={82} gameSlug="just-lift" size="lg" />
    );
    expect(screen.getByText("82")).toBeInTheDocument();
    expect(screen.getByTestId("arena-competition-score")).toHaveTextContent("82");
    rerender(<ScoreChip score={82} size="lg" />);
    expect(screen.getByText("82")).toBeInTheDocument();
  });
});
