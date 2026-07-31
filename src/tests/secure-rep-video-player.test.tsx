// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const mockTrack = vi.fn();

vi.mock("@/lib/analytics", () => ({
  track: (...args: unknown[]) => mockTrack(...args),
}));

import { SecureRepVideoPlayer } from "@/components/media/secure-rep-video-player";

const CAPTURE_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const SIGNED_URL = "https://storage.example.com/rep-videos/clip.mp4?token=secret";

function assertTrackNeverIncludesUrls() {
  for (const call of mockTrack.mock.calls) {
    const props = (call[1] ?? {}) as Record<string, unknown>;
    expect(props).not.toHaveProperty("signedUrl");
    expect(props).not.toHaveProperty("playbackUrl");
    expect(props).not.toHaveProperty("videoUrl");
    expect(JSON.stringify(props)).not.toMatch(/https?:\/\//);
  }
}

describe("SecureRepVideoPlayer", () => {
  beforeEach(() => {
    mockTrack.mockClear();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders "Replay your rep" when hasStoredVideo=true and does not fetch until click', () => {
    const fetchSignedUrl = vi.fn();

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
      />
    );

    expect(screen.getByTestId("secure-rep-video-player")).toHaveAttribute(
      "data-phase",
      "idle"
    );
    expect(screen.getByTestId("replay-your-rep")).toHaveTextContent(
      "Replay your rep"
    );
    expect(fetchSignedUrl).not.toHaveBeenCalled();
  });

  it("shows loading then video after click when fetch resolves ok", async () => {
    const fetchSignedUrl = vi.fn().mockResolvedValue({
      ok: true,
      signedUrl: SIGNED_URL,
      expiresInSeconds: 900,
    });

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
      />
    );

    fireEvent.click(screen.getByTestId("replay-your-rep"));

    expect(screen.getByTestId("secure-rep-video-player")).toHaveAttribute(
      "data-phase",
      "loading"
    );

    await waitFor(() => {
      expect(screen.getByTestId("secure-rep-video-element")).toBeInTheDocument();
    });

    expect(screen.getByTestId("secure-rep-video-player")).toHaveAttribute(
      "data-phase",
      "ready"
    );
    expect(fetchSignedUrl).toHaveBeenCalledTimes(1);
    expect(fetchSignedUrl).toHaveBeenCalledWith(CAPTURE_ID);
    expect(screen.getByTestId("secure-rep-video-element")).toHaveAttribute(
      "src",
      SIGNED_URL
    );
    expect(mockTrack).toHaveBeenCalledWith("playback_request_succeeded", {});
    assertTrackNeverIncludesUrls();
  });

  it("renders missing asset state when hasStoredVideo=false without fetching", () => {
    const fetchSignedUrl = vi.fn();

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo={false}
        fetchSignedUrl={fetchSignedUrl}
      />
    );

    expect(screen.getByTestId("secure-rep-video-player")).toHaveAttribute(
      "data-phase",
      "missing"
    );
    expect(screen.getByTestId("playback-state-missing")).toHaveTextContent(
      /no stored video/i
    );
    expect(screen.queryByTestId("replay-your-rep")).not.toBeInTheDocument();
    expect(fetchSignedUrl).not.toHaveBeenCalled();
  });

  it("renders denied state when fetch returns forbidden", async () => {
    const fetchSignedUrl = vi.fn().mockResolvedValue({
      ok: false,
      reason: "forbidden",
    });

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
      />
    );

    fireEvent.click(screen.getByTestId("replay-your-rep"));

    await waitFor(() => {
      expect(screen.getByTestId("playback-state-denied")).toBeInTheDocument();
    });

    expect(screen.getByTestId("secure-rep-video-player")).toHaveAttribute(
      "data-phase",
      "denied"
    );
    expect(screen.getByTestId("playback-state-denied")).toHaveTextContent(
      /not authorized/i
    );
    expect(mockTrack).toHaveBeenCalledWith("playback_request_denied", {
      reason: "forbidden",
    });
    assertTrackNeverIncludesUrls();
  });

  it("refreshes once on expired URL error and does not loop forever", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    let resolveRefresh: (value: {
      ok: true;
      signedUrl: string;
      expiresInSeconds: number;
    }) => void = () => {};
    const refreshPromise = new Promise<{
      ok: true;
      signedUrl: string;
      expiresInSeconds: number;
    }>((resolve) => {
      resolveRefresh = resolve;
    });

    const fetchSignedUrl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        signedUrl: SIGNED_URL,
        expiresInSeconds: 30,
      })
      .mockReturnValueOnce(refreshPromise);

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
      />
    );

    fireEvent.click(screen.getByTestId("replay-your-rep"));

    await waitFor(() => {
      expect(screen.getByTestId("secure-rep-video-element")).toBeInTheDocument();
    });

    vi.advanceTimersByTime(26_000);

    fireEvent.error(screen.getByTestId("secure-rep-video-element"));

    await waitFor(() => {
      expect(fetchSignedUrl).toHaveBeenCalledTimes(2);
    });

    resolveRefresh({
      ok: true,
      signedUrl: "https://storage.example.com/rep-videos/clip.mp4?token=refreshed",
      expiresInSeconds: 30,
    });

    await waitFor(() => {
      expect(screen.getByTestId("secure-rep-video-player")).toHaveAttribute(
        "data-phase",
        "ready"
      );
    });

    vi.advanceTimersByTime(26_000);
    fireEvent.error(screen.getByTestId("secure-rep-video-element"));

    await waitFor(() => {
      expect(fetchSignedUrl).toHaveBeenCalledTimes(2);
    });

    const terminalPhase = screen
      .getByTestId("secure-rep-video-player")
      .getAttribute("data-phase");
    expect(terminalPhase).not.toBe("loading");
    expect(terminalPhase).not.toBe("ready");
    expect(terminalPhase).not.toBe("expired");

    expect(fetchSignedUrl).toHaveBeenCalledTimes(2);
    expect(mockTrack).toHaveBeenCalledWith("playback_url_refreshed", {
      refreshed: true,
    });
    assertTrackNeverIncludesUrls();
  });

  it("clears video src when repCaptureId changes", async () => {
    const removeAttributeSpy = vi.spyOn(
      HTMLVideoElement.prototype,
      "removeAttribute"
    );
    const fetchSignedUrl = vi.fn().mockResolvedValue({
      ok: true,
      signedUrl: SIGNED_URL,
      expiresInSeconds: 900,
    });

    const { rerender } = render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
        autoActivate
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("secure-rep-video-element")).toBeInTheDocument();
    });

    await act(async () => {
      rerender(
        <SecureRepVideoPlayer
          repCaptureId="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
          hasStoredVideo
          fetchSignedUrl={fetchSignedUrl}
          autoActivate
        />
      );
    });

    expect(removeAttributeSpy).toHaveBeenCalledWith("src");
    removeAttributeSpy.mockRestore();
  });

  it("exposes controls, playsInline, and aria-label on the video element", async () => {
    const fetchSignedUrl = vi.fn().mockResolvedValue({
      ok: true,
      signedUrl: SIGNED_URL,
      expiresInSeconds: 900,
    });

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
        replayLabel="Watch my rep"
        autoActivate
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("secure-rep-video-element")).toBeInTheDocument();
    });

    const video = screen.getByTestId("secure-rep-video-element");
    expect(video).toHaveAttribute("controls");
    expect(video).toHaveProperty("playsInline", true);
    expect(video).toHaveAttribute("aria-label", "Watch my rep");
  });

  it("autoActivate=true triggers fetch without CTA click", async () => {
    const fetchSignedUrl = vi.fn().mockResolvedValue({
      ok: true,
      signedUrl: SIGNED_URL,
      expiresInSeconds: 900,
    });

    render(
      <SecureRepVideoPlayer
        repCaptureId={CAPTURE_ID}
        hasStoredVideo
        fetchSignedUrl={fetchSignedUrl}
        autoActivate
      />
    );

    expect(screen.queryByTestId("replay-your-rep")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(fetchSignedUrl).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(screen.getByTestId("secure-rep-video-element")).toBeInTheDocument();
    });
  });
});
