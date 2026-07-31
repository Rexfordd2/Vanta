/**
 * Redact signed asset / image URLs from operator log payloads.
 * Never log raw signed URLs, tokens, or absolute media URLs.
 */
const URL_RE = /https?:\/\/[^\s"']+/gi;
const SIGNED_HINT =
  /(token=|X-Amz-|Signature=|sig=|signed|supabase\.co\/storage)/i;

export function redactMediaUrlsInText(text: string): string {
  return text.replace(URL_RE, (match) =>
    SIGNED_HINT.test(match) || /thumbnail|rep-videos|rep-thumbnails|music-tracks/i.test(match)
      ? "[redacted:media-url]"
      : "[redacted:url]"
  );
}

export function scrubLogFields(
  fields: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (
      /(signed.?url|playback.?url|video.?url|thumbnail.?url|image.?url|avatar.?url|artwork.?url)/i.test(
        key
      )
    ) {
      continue;
    }
    if (typeof value === "string") {
      out[key] = redactMediaUrlsInText(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}
