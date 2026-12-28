// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MovementDiagnosticsPanel } from "@/components/arena/movement-diagnostics-panel";
import type { MovementDiagnosticsSnapshot } from "@/lib/capture/movement-diagnostics";

const snapshot: MovementDiagnosticsSnapshot = {
  cameraFps: 29,
  inferenceFps: 27,
  inferenceMeanMs: 11,
  inferenceP95Ms: 19,
  skippedFrames: { stale: 0, hidden: 0, notReady: 1, error: 0 },
  activeTrackingLoops: 1,
  activeCameraTracks: 1,
  calibrationFailures: 0,
  meanTrackingConfidence: 0.82,
  processingLatencyMeanMs: 14,
  processingLatencyP95Ms: 22,
  duplicateEvents: 0,
  eventsEmitted: 3,
  outOfFrameMs: 0,
  detectIntervalMs: 33,
  latencyNote: "",
};

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState({}, "", "/?movementDiagnostics=1");
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  window.history.replaceState({}, "", "/");
});

const play = (seconds: number) =>
  act(() => {
    vi.advanceTimersByTime(seconds * 1000);
  });

describe("movement diagnostics copy report", () => {
  it("copies a report with the game name and the session numbers", async () => {
    render(<MovementDiagnosticsPanel read={() => snapshot} active feature="Live Beat" />);
    play(3);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy report" }));
    });
    const text = writeText.mock.calls[0]![0];
    expect(text).toContain("Movement diagnostics report (Vanta)");
    expect(text).toContain("Feature: Live Beat");
    expect(text).toContain("Seconds with camera frames: 3");
    expect(screen.getByRole("status").textContent).toContain("Report copied");
  });

  it("can still copy after the camera turns off, and a new camera session starts a new report", async () => {
    const { rerender } = render(<MovementDiagnosticsPanel read={() => snapshot} active feature="Move on Cue" />);
    play(2);
    rerender(<MovementDiagnosticsPanel read={() => snapshot} active={false} feature="Move on Cue" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy report" }));
    });
    expect(writeText.mock.calls[0]![0]).toContain("Seconds with camera frames: 2");
    rerender(<MovementDiagnosticsPanel read={() => snapshot} active feature="Move on Cue" />);
    play(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy report" }));
    });
    expect(writeText.mock.calls[1]![0]).toContain("Seconds with camera frames: 1");
  });

  it("shows the text to select when copying is refused", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<MovementDiagnosticsPanel read={() => snapshot} active />);
    play(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy report" }));
    });
    expect(screen.getByRole("status").textContent).toContain("Select the text below");
    expect((screen.getByLabelText("Diagnostics report") as HTMLTextAreaElement).value).toContain("Feature: Movement game");
  });

  it("stays hidden in a production build even with the address flag", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    render(<MovementDiagnosticsPanel read={() => snapshot} active />);
    expect(screen.queryByRole("button", { name: "Copy report" })).toBeNull();
  });
});
