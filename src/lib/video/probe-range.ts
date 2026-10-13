/** First bytes the metadata probe is willing to read. */
export const VIDEO_PROBE_PREFIX_BYTES = 8 * 1024 * 1024;

/**
 * Inclusive end of an HTTP Range for a metadata probe.
 *
 * Disposable Storage hangs, and the proxy then closes the socket, when the
 * range end is past the object. `bytes=0-8388607` does that for every clip
 * smaller than 8 MiB. The end must be the last byte that exists.
 */
export function videoProbeRangeHeader(contentLength: number): string | null {
  if (!Number.isFinite(contentLength) || contentLength < 1) return null;
  const end = Math.min(Math.floor(contentLength), VIDEO_PROBE_PREFIX_BYTES) - 1;
  if (end < 0) return null;
  return `bytes=0-${end}`;
}
