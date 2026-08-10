import { afterEach, describe, expect, it } from "vitest";
import {
  getRepThumbnailsBucket,
  getRepVideosBucket,
  getSupabaseAnonKey,
  getSupabaseUrl,
  hasSupabasePublicEnv,
} from "@/lib/supabase/env";

const ORIGINAL_REP_VIDEOS_BUCKET = process.env.SUPABASE_REP_VIDEOS_BUCKET;
const ORIGINAL_REP_THUMBNAILS_BUCKET =
  process.env.SUPABASE_REP_THUMBNAILS_BUCKET;
const ORIGINAL_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ORIGINAL_SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

afterEach(() => {
  restoreEnv("SUPABASE_REP_VIDEOS_BUCKET", ORIGINAL_REP_VIDEOS_BUCKET);
  restoreEnv(
    "SUPABASE_REP_THUMBNAILS_BUCKET",
    ORIGINAL_REP_THUMBNAILS_BUCKET
  );
  restoreEnv("NEXT_PUBLIC_SUPABASE_URL", ORIGINAL_SUPABASE_URL);
  restoreEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", ORIGINAL_SUPABASE_ANON_KEY);
});

describe("Supabase public env access", () => {
  it("reads the statically-addressed public variables used by client uploads", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-anon-key";

    expect(hasSupabasePublicEnv()).toBe(true);
    expect(getSupabaseUrl()).toBe("https://example.supabase.co");
    expect(getSupabaseAnonKey()).toBe("public-anon-key");
  });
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
