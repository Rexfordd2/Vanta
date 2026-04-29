import { afterEach, describe, expect, it } from "vitest";
import { getRepThumbnailsBucket, getRepVideosBucket } from "@/lib/supabase/env";

const ORIGINAL_REP_VIDEOS_BUCKET = process.env.SUPABASE_REP_VIDEOS_BUCKET;
const ORIGINAL_REP_THUMBNAILS_BUCKET =
  process.env.SUPABASE_REP_THUMBNAILS_BUCKET;

afterEach(() => {
  process.env.SUPABASE_REP_VIDEOS_BUCKET = ORIGINAL_REP_VIDEOS_BUCKET;
  process.env.SUPABASE_REP_THUMBNAILS_BUCKET = ORIGINAL_REP_THUMBNAILS_BUCKET;
});

describe("supabase bucket env normalization", () => {
  it("uses defaults when bucket env vars are unset or blank", () => {
    delete process.env.SUPABASE_REP_VIDEOS_BUCKET;
    delete process.env.SUPABASE_REP_THUMBNAILS_BUCKET;
    expect(getRepVideosBucket()).toBe("rep-videos");
    expect(getRepThumbnailsBucket()).toBe("rep-thumbnails");

    process.env.SUPABASE_REP_VIDEOS_BUCKET = "   ";
    process.env.SUPABASE_REP_THUMBNAILS_BUCKET = "\n\t";
    expect(getRepVideosBucket()).toBe("rep-videos");
    expect(getRepThumbnailsBucket()).toBe("rep-thumbnails");
  });

  it("trims bucket env vars to avoid newline mismatch in readiness checks", () => {
    process.env.SUPABASE_REP_VIDEOS_BUCKET = " rep-videos\r\n";
    process.env.SUPABASE_REP_THUMBNAILS_BUCKET = "\trep-thumbnails\n";
    expect(getRepVideosBucket()).toBe("rep-videos");
    expect(getRepThumbnailsBucket()).toBe("rep-thumbnails");
  });

  it("normalizes escaped newline and quoted bucket env var values", () => {
    process.env.SUPABASE_REP_VIDEOS_BUCKET = "\"rep-videos\\r\\n\"";
    process.env.SUPABASE_REP_THUMBNAILS_BUCKET = "'rep-thumbnails\\n'";
    expect(getRepVideosBucket()).toBe("rep-videos");
    expect(getRepThumbnailsBucket()).toBe("rep-thumbnails");
  });
});
