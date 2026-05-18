import { describe, expect, it } from "vitest";
import { probeMp4Buffer } from "@/lib/video/mp4-metadata";

describe("probeMp4Buffer", () => {
  it("returns nulls for empty buffer", () => {
    expect(probeMp4Buffer(new Uint8Array(0))).toEqual({
      durationMs: null,
      width: null,
      height: null,
      fps: null,
    });
  });
});
