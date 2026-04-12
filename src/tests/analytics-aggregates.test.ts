import { describe, expect, it } from "vitest";
import { aggregateAnalyticsEvents } from "@/lib/analytics-aggregates";

describe("aggregateAnalyticsEvents", () => {
  it("counts event names and computes retry rate", () => {
    const rows = [
      { name: "clip_upload", props: {} },
      { name: "clip_upload", props: {} },
      { name: "retry_started", props: {} },
      { name: "retry_completed", props: { scoreDelta: 4, improved: true } },
      { name: "analysis_completed", props: {} },
      { name: "signup", props: { role: "athlete" } },
    ];
    const a = aggregateAnalyticsEvents(rows);
    expect(a.clipUploads).toBe(2);
    expect(a.signups).toBe(1);
    expect(a.analysesCompleted).toBe(1);
    expect(a.retryRate).toBe(50);
    expect(a.avgImprovementDelta).toBe(4);
  });

  it("returns null retry rate when no uploads", () => {
    const a = aggregateAnalyticsEvents([{ name: "signup", props: {} }]);
    expect(a.retryRate).toBeNull();
    expect(a.avgImprovementDelta).toBeNull();
  });
});
