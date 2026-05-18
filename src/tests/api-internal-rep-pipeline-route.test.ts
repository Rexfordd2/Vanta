import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockRunJob = vi.fn();

vi.mock("@/modules/rep-processing/rep-video-pipeline", () => ({
  runRepVideoPipelineJob: (...args: unknown[]) => mockRunJob(...args),
}));

import { POST } from "@/app/api/internal/rep-video-pipeline/route";

describe("POST /api/internal/rep-video-pipeline — failure envelope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.INTERNAL_REP_VIDEO_PIPELINE_SECRET = "test-secret";
    mockRunJob.mockResolvedValue(undefined);
  });

  it("returns UNAUTHORIZED without leaking secret hints when bearer is wrong", async () => {
    const req = new NextRequest("http://localhost/api/internal/rep-video-pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer wrong" },
      body: JSON.stringify({ repCaptureId: "550e8400-e29b-41d4-a716-446655440001" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("UNAUTHORIZED");
    expect(JSON.stringify(json)).not.toMatch(/test-secret/);
  });

  it("returns VIDEO_PROCESSING_FAILED without worker exception message when job throws", async () => {
    mockRunJob.mockRejectedValueOnce(new Error("internal_worker_stack_explodes"));

    const req = new NextRequest("http://localhost/api/internal/rep-video-pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer test-secret" },
      body: JSON.stringify({ repCaptureId: "550e8400-e29b-41d4-a716-446655440001" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("VIDEO_PROCESSING_FAILED");
    expect(JSON.stringify(json)).not.toMatch(/internal_worker_stack_explodes/);
  });
});
