// @vitest-environment jsdom

/**
 * Live camera sign-off: LiveCapturePanel lifecycle in a DOM.
 * Overlays are stubbed (no MediaPipe in jsdom); the camera session is a fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { LiveCaptureSession } from "@/lib/capture/media-recorder";
import type { MovementId } from "@/types/movements";

const requestMock = vi.hoisted(() => ({
  fn: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@/lib/capture/media-recorder", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/capture/media-recorder")>();
  return {
    ...actual,
    requestLiveCaptureSession: () => requestMock.fn(),
  };
});

vi.mock("@/components/athlete/capture-joint-map-overlay", () => ({
  CaptureJointMapOverlay: () => null,
}));

vi.mock("@/components/athlete/capture-readiness-overlay", () => ({
  CaptureReadinessOverlay: () => null,
  CaptureReadinessConfirm: () => null,
}));

import { LiveCapturePanel } from "@/components/athlete/live-capture-panel";

type Listener = () => void;

function fakeSession(overrides: Partial<LiveCaptureSession> = {}) {
  const listeners: Listener[] = [];
  const track = {
    stop: vi.fn(),
    addEventListener: (_: string, l: Listener) => listeners.push(l),
    removeEventListener: (_: string, l: Listener) => {
      const i = listeners.indexOf(l);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  const session = {
    stream,
    mimeType: "video/webm",
    start: vi.fn(),
    stop: vi.fn(async () => new File(["x"], "live-capture.webm", { type: "video/webm" })),
    release: vi.fn(),
    ...overrides,
  } as LiveCaptureSession & {
    release: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
  };
  const endTrack = () => listeners.slice().forEach((l) => l());
  return { session, endTrack, listeners };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function renderPanel() {
  return render(
    <LiveCapturePanel
      onFile={vi.fn()}
      busy={false}
      cameraAngle={"side" as never}
      cameraAngleLabel="Side"
      movementId={"back_squat" as MovementId}
      onUploadInstead={vi.fn()}
      onClose={vi.fn()}
    />
  );
}

beforeEach(() => {
  requestMock.fn.mockReset();
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("LiveCapturePanel lifecycle", () => {
  it("turns the camera off when permission resolves after the panel closed", async () => {
    const pending = deferred<unknown>();
    requestMock.fn.mockReturnValue(pending.promise);
    const { unmount } = renderPanel();
    await waitFor(() => expect(requestMock.fn).toHaveBeenCalledTimes(1));

    unmount();
    const { session } = fakeSession();
    await act(async () => {
      pending.resolve(session);
      await pending.promise;
    });
    expect(session.release).toHaveBeenCalled();
  });

  it("releases the camera on unmount once it is live", async () => {
    const { session } = fakeSession();
    requestMock.fn.mockResolvedValue(session);
    const { unmount } = renderPanel();
    await screen.findByTestId("capture-record-button");
    unmount();
    expect(session.release).toHaveBeenCalled();
  });

  it("asks for the camera once on mount", async () => {
    const { session } = fakeSession();
    requestMock.fn.mockResolvedValue(session);
    renderPanel();
    await screen.findByTestId("capture-record-button");
    expect(requestMock.fn).toHaveBeenCalledTimes(1);
  });

  it("shows a readable error when recording cannot start after the countdown", async () => {
    const { LiveCaptureError } = await import("@/lib/capture/media-recorder");
    const { session } = fakeSession({
      start: vi.fn(() => {
        throw new LiveCaptureError("record_failed", "nope");
      }),
    });
    requestMock.fn.mockResolvedValue(session);
    renderPanel();
    fireEvent.click(await screen.findByTestId("capture-record-button"));
    await waitFor(() => expect(session.release).toHaveBeenCalled(), { timeout: 4000 });
    expect(screen.queryByTestId("capture-record-button")).not.toBeInTheDocument();
  });

  it("handles the camera being turned off from outside", async () => {
    const { session, endTrack, listeners } = fakeSession();
    requestMock.fn.mockResolvedValue(session);
    renderPanel();
    await screen.findByTestId("capture-record-button");
    expect(listeners.length).toBeGreaterThan(0);
    act(() => endTrack());
    await waitFor(() => expect(session.release).toHaveBeenCalled());
    expect(await screen.findByText(/camera turned off/i)).toBeInTheDocument();
  });
});
