"use client";

/**
 * Authorized private-rep video player.
 *
 * Signed URLs are fetched only after explicit athlete/coach intent (or when
 * `activateOnView` enters the viewport). URLs stay in component state only —
 * never localStorage, sessionStorage, query strings, analytics, or logs.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";

export type SecurePlaybackReason =
  | "unauthenticated"
  | "not_found"
  | "forbidden"
  | "missing_video"
  | "storage_error"
  | "rate_limited"
  | "unsupported"
  | "expired"
  | "unknown";

export type SecurePlaybackFetchResult =
  | { ok: true; signedUrl: string; expiresInSeconds: number }
  | { ok: false; reason: string };

export type SecureRepVideoPlayerProps = {
  repCaptureId: string;
  /** When false, render unavailable without requesting a URL. */
  hasStoredVideo: boolean;
  fetchSignedUrl: (repCaptureId: string) => Promise<SecurePlaybackFetchResult>;
  /** Visible CTA / aria label stem. */
  replayLabel?: string;
  className?: string;
  /**
   * When true, request a signed URL once the player enters the viewport
   * (IntersectionObserver). Default false — wait for explicit CTA.
   */
  activateOnView?: boolean;
  /**
   * When true, begin loading immediately (parent already captured replay intent).
   */
  autoActivate?: boolean;
  /** Optional captions track URL (same-origin or already authorized). */
  captionsSrc?: string | null;
};

type PlayerPhase =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; url: string; expiresAtMs: number }
  | { kind: "denied"; reason: SecurePlaybackReason }
  | { kind: "missing" }
  | { kind: "expired" }
  | { kind: "unsupported" }
  | { kind: "failed"; reason: SecurePlaybackReason };

const REFRESH_SKEW_MS = 5_000;

function normalizeReason(reason: string | undefined): SecurePlaybackReason {
  switch (reason) {
    case "unauthenticated":
    case "not_found":
    case "forbidden":
    case "missing_video":
    case "storage_error":
    case "rate_limited":
    case "unsupported":
    case "expired":
      return reason;
    default:
      return "unknown";
  }
}

function trackPlayback(
  name:
    | "playback_request_succeeded"
    | "playback_request_denied"
    | "playback_asset_missing"
    | "playback_url_refreshed"
    | "playback_failed",
  props: { reason?: string; refreshed?: boolean }
) {
  // Never include signed URLs, capture IDs, or emails.
  track(name, props);
}

export function SecureRepVideoPlayer({
  repCaptureId,
  hasStoredVideo,
  fetchSignedUrl,
  replayLabel = "Replay your rep",
  className,
  activateOnView = false,
  autoActivate = false,
  captionsSrc = null,
}: SecureRepVideoPlayerProps) {
  const [phase, setPhase] = useState<PlayerPhase>(
    hasStoredVideo ? { kind: "idle" } : { kind: "missing" }
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const inFlightRef = useRef(false);
  const refreshUsedRef = useRef(false);
  const mountedRef = useRef(true);
  const activatedRef = useRef(false);

  const clearPlayer = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    setPhase(hasStoredVideo ? { kind: "idle" } : { kind: "missing" });
    inFlightRef.current = false;
    refreshUsedRef.current = false;
    activatedRef.current = false;
  }, [hasStoredVideo]);

  useEffect(() => {
    mountedRef.current = true;
    const videoEl = videoRef.current;
    return () => {
      mountedRef.current = false;
      if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute("src");
        videoEl.load();
      }
    };
  }, []);

  useEffect(() => {
    clearPlayer();
  }, [repCaptureId, clearPlayer]);

  useEffect(() => {
    if (!hasStoredVideo) {
      setPhase({ kind: "missing" });
    }
  }, [hasStoredVideo]);

  const requestUrl = useCallback(
    async (opts: { refreshed: boolean }) => {
      if (!hasStoredVideo) {
        setPhase({ kind: "missing" });
        trackPlayback("playback_asset_missing", {});
        return;
      }
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setPhase({ kind: "loading" });

      try {
        const result = await fetchSignedUrl(repCaptureId);
        if (!mountedRef.current) return;

        if (!result.ok) {
          const reason = normalizeReason(result.reason);
          if (reason === "missing_video" || reason === "not_found") {
            setPhase({ kind: "missing" });
            trackPlayback("playback_asset_missing", { reason });
          } else if (reason === "forbidden" || reason === "unauthenticated") {
            setPhase({ kind: "denied", reason });
            trackPlayback("playback_request_denied", { reason });
          } else {
            setPhase({ kind: "failed", reason });
            trackPlayback("playback_failed", { reason });
          }
          return;
        }

        // Bound expiry tracking locally; never persist the URL.
        const expiresAtMs =
          Date.now() + Math.max(30, result.expiresInSeconds) * 1000;
        setPhase({ kind: "ready", url: result.signedUrl, expiresAtMs });
        if (opts.refreshed) {
          trackPlayback("playback_url_refreshed", { refreshed: true });
        } else {
          trackPlayback("playback_request_succeeded", {});
        }
      } catch {
        if (!mountedRef.current) return;
        setPhase({ kind: "failed", reason: "unknown" });
        trackPlayback("playback_failed", { reason: "unknown" });
      } finally {
        inFlightRef.current = false;
      }
    },
    [fetchSignedUrl, hasStoredVideo, repCaptureId]
  );

  const activate = useCallback(() => {
    if (activatedRef.current && phase.kind === "ready") return;
    activatedRef.current = true;
    refreshUsedRef.current = false;
    void requestUrl({ refreshed: false });
  }, [phase.kind, requestUrl]);

  useEffect(() => {
    if (!autoActivate || !hasStoredVideo) return;
    if (activatedRef.current) return;
    activate();
  }, [activate, autoActivate, hasStoredVideo, repCaptureId]);

  useEffect(() => {
    if (!activateOnView || !hasStoredVideo) return;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting && e.intersectionRatio > 0);
        if (hit && !activatedRef.current) {
          activate();
        }
      },
      { root: null, threshold: 0.35 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activate, activateOnView, hasStoredVideo, repCaptureId]);

  const handleMediaError = useCallback(() => {
      if (phase.kind !== "ready") return;
      const expired = Date.now() >= phase.expiresAtMs - REFRESH_SKEW_MS;
      if (expired && !refreshUsedRef.current) {
        refreshUsedRef.current = true;
        setPhase({ kind: "expired" });
        void requestUrl({ refreshed: true });
        return;
      }
      // One refresh already used, or non-expiry failure.
      const video = videoRef.current;
      const mediaError = video?.error;
      if (mediaError?.code === mediaError?.MEDIA_ERR_SRC_NOT_SUPPORTED) {
        setPhase({ kind: "unsupported" });
        trackPlayback("playback_failed", { reason: "unsupported" });
        return;
      }
      setPhase({ kind: "failed", reason: expired ? "expired" : "unknown" });
      trackPlayback("playback_failed", {
        reason: expired ? "expired" : "unknown",
      });
    },
    [phase, requestUrl]
  );

  const statusMessage = (() => {
    switch (phase.kind) {
      case "loading":
        return "Loading your video…";
      case "missing":
        return "This capture has no stored video to replay.";
      case "denied":
        return phase.reason === "unauthenticated"
          ? "Sign in again to replay this capture."
          : "You are not authorized to replay this capture.";
      case "expired":
        return "Refreshing your secure playback link…";
      case "unsupported":
        return "This browser cannot play the stored video format.";
      case "failed":
        return phase.reason === "rate_limited"
          ? "Too many playback requests. Wait a moment and try again."
          : "Playback failed. Try again.";
      default:
        return null;
    }
  })();

  return (
    <div
      ref={rootRef}
      className={cn(
        "rounded-sm border border-edge/60 bg-depth/50",
        className
      )}
      data-testid="secure-rep-video-player"
      data-phase={phase.kind}
    >
      {phase.kind === "idle" ? (
        <div className="flex flex-col items-stretch gap-3 p-4">
          <p className="text-sm text-fg-muted">
            Watch the capture that produced this result. Playback uses a
            short-lived private link.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={activate}
            aria-label={replayLabel}
            data-testid="replay-your-rep"
          >
            {replayLabel}
          </Button>
        </div>
      ) : null}

      {phase.kind === "loading" || phase.kind === "expired" ? (
        <div
          className="aspect-video flex items-center justify-center"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={statusMessage ?? "Loading video"}
        >
          <div
            className="h-6 w-6 rounded-full border-2 border-vanta-ash border-t-transparent animate-spin"
            aria-hidden="true"
          />
          <span className="sr-only">{statusMessage}</span>
        </div>
      ) : null}

      {phase.kind === "ready" ? (
        <div className="p-2 sm:p-3">
          <video
            ref={videoRef}
            key={phase.url}
            src={phase.url}
            controls
            playsInline
            preload="metadata"
            controlsList="nodownload"
            className="w-full max-w-full rounded-sm bg-vanta-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            style={{ aspectRatio: "16 / 9" }}
            aria-label={replayLabel}
            onError={handleMediaError}
            data-testid="secure-rep-video-element"
          >
            {captionsSrc ? (
              <track kind="captions" src={captionsSrc} label="Captions" />
            ) : null}
            Your browser does not support video playback.
          </video>
        </div>
      ) : null}

      {phase.kind === "missing" ||
      phase.kind === "denied" ||
      phase.kind === "unsupported" ||
      phase.kind === "failed" ? (
        <div
          className="flex flex-col gap-3 p-4"
          role="status"
          aria-live="polite"
          data-testid={`playback-state-${phase.kind}`}
        >
          <p className="text-sm text-fg-muted">{statusMessage}</p>
          {phase.kind === "failed" && hasStoredVideo ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                refreshUsedRef.current = false;
                void requestUrl({ refreshed: false });
              }}
              aria-label="Retry secure playback"
            >
              Try again
            </Button>
          ) : null}
          {phase.kind === "denied" && phase.reason === "unauthenticated" ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                window.location.assign("/login");
              }}
            >
              Sign in
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Clears any in-memory player URL state by remounting via key change. */
export function securePlaybackRemountKey(repCaptureId: string, epoch: number) {
  return `${repCaptureId}:${epoch}`;
}
