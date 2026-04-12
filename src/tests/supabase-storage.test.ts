import { describe, expect, it } from "vitest";
import {
  buildRepThumbnailPath,
  buildRepVideoPath,
} from "@/lib/supabase/storage";

describe("Supabase storage helpers", () => {
  it("builds stable rep video paths", () => {
    expect(
      buildRepVideoPath({
        athleteId: "athlete-1",
        sessionId: "session-1",
        repId: "rep-1",
        filename: "My Video.MP4",
      })
    ).toBe("athlete-1/session-1/rep-1/my-video.mp4");
  });

  it("builds stable rep thumbnail paths", () => {
    expect(
      buildRepThumbnailPath({
        athleteId: "athlete-1",
        sessionId: "session-1",
        repId: "rep-1",
        filename: "Thumb 01.PNG",
      })
    ).toBe("athlete-1/session-1/rep-1/thumbnail/thumb-01.png");
  });
});
