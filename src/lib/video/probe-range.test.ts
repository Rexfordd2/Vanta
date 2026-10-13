import { describe, expect, it } from "vitest";
import { VIDEO_PROBE_PREFIX_BYTES, videoProbeRangeHeader } from "./probe-range";

describe("videoProbeRangeHeader", () => {
  it("stops on the last byte of a clip smaller than the prefix", () => {
    expect(videoProbeRangeHeader(290_946)).toBe("bytes=0-290945");
  });

  it("keeps the 8 MiB prefix when the object is larger", () => {
    expect(videoProbeRangeHeader(VIDEO_PROBE_PREFIX_BYTES + 50)).toBe(
      "bytes=0-8388607",
    );
  });

  it("refuses an empty or unknown length instead of guessing past EOF", () => {
    expect(videoProbeRangeHeader(0)).toBeNull();
    expect(videoProbeRangeHeader(Number.NaN)).toBeNull();
    expect(videoProbeRangeHeader(-1)).toBeNull();
  });
});
