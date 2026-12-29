/**
 * Site navigation: test pages live under Settings > Labs, and the Arcade tab
 * lists every training mode, Athletic Trials and Apocalyptic Training included.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/app/settings/actions", () => ({}));
vi.mock("@/app/app/privacy-actions", () => ({}));
vi.mock("@/app/(auth)/actions", () => ({ logoutAction: vi.fn() }));
vi.mock("@/components/athlete/athlete-houze-sharing-card", () => ({ AthleteHouzeSharingCard: () => null }));
vi.mock("@/components/nav/athlete-nav", () => ({ AthleteHeader: () => null }));

import { LabsCard } from "@/components/athlete/settings-screen";
import { GameModesHub } from "@/components/game-modes/arcade-mode-surfaces";
import { listChallengesForMode, listTrainingGameModes } from "@/lib/game/training-game-config";

describe("Settings > Labs", () => {
  it("always links Audio test, and Voice lab only when it is allowed", () => {
    const off = renderToStaticMarkup(<LabsCard labs={{ voiceLab: false }} />);
    expect(off).toContain("Labs");
    expect(off).toContain('href="/app/audio-test"');
    expect(off).not.toContain("/app/voice-lab");

    const on = renderToStaticMarkup(<LabsCard labs={{ voiceLab: true }} />);
    expect(on).toContain('href="/app/voice-lab"');
    expect(on).toContain("The microphone stays off.");
  });
});

describe("Arcade tab", () => {
  it("links Athletic Trials and Apocalyptic Training from the hub", () => {
    const modes = listTrainingGameModes();
    const counts = Object.fromEntries(modes.map((m) => [m.id, listChallengesForMode(m.id).length]));
    const html = renderToStaticMarkup(
      <GameModesHub modes={modes} challengeCounts={counts} sponsoredEvents={[]} />,
    );
    expect(html).toContain('href="/app/game-modes/athletic-trials"');
    expect(html).toContain('href="/app/game-modes/apocalyptic-training"');
    expect(html).toContain("Athletic Trials");
    expect(html).toContain("Apocalyptic Training");
  });
});
