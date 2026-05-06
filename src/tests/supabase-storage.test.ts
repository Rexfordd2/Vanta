import { describe, expect, it } from "vitest";
import {
  buildMusicTrackMp3Path,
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

  it("builds stable music track MP3 paths", () => {
    expect(
      buildMusicTrackMp3Path({
        athleteId: "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee",
        trackId: "bbbbbbbb-cccc-4ddd-eeee-ffffffffffff",
        filename: "My Song!!.mp3",
      })
    ).toBe(
      "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee/bbbbbbbb-cccc-4ddd-eeee-ffffffffffff/my-song--.mp3"
    );
  });
});
