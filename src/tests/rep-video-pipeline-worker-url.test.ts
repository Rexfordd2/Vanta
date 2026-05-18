import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { resolveRepVideoPipelineWorkerUrl } from "@/modules/rep-processing/rep-video-pipeline";

describe("resolveRepVideoPipelineWorkerUrl", () => {
  const snapshot = { ...process.env };

  beforeEach(() => {
    process.env = { ...snapshot };
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;
    delete process.env.PORT;
    // @ts-expect-error — test mutates env; Node typings mark NODE_ENV read-only
    process.env.NODE_ENV = "test";
  });

  afterEach(() => {
    process.env = snapshot;
  });

  it("prefers NEXT_PUBLIC_APP_URL with trailing slash stripped", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://example.com/";
    expect(resolveRepVideoPipelineWorkerUrl()).toBe(
      "https://example.com/api/internal/rep-video-pipeline"
    );
  });

  it("uses VERCEL_URL when app URL is unset", () => {
    process.env.VERCEL_URL = "myapp.vercel.app";
    expect(resolveRepVideoPipelineWorkerUrl()).toBe(
      "https://myapp.vercel.app/api/internal/rep-video-pipeline"
    );
  });

  it("normalizes VERCEL_URL when it already includes a scheme", () => {
    process.env.VERCEL_URL = "https://myapp.vercel.app";
    expect(resolveRepVideoPipelineWorkerUrl()).toBe(
      "https://myapp.vercel.app/api/internal/rep-video-pipeline"
    );
  });

  it("returns localhost in development when no public origin is set", () => {
    // @ts-expect-error — test mutates env; Node typings mark NODE_ENV read-only
    process.env.NODE_ENV = "development";
    process.env.PORT = "3005";
    expect(resolveRepVideoPipelineWorkerUrl()).toBe(
      "http://127.0.0.1:3005/api/internal/rep-video-pipeline"
    );
  });

  it("returns null in test/production without app url or vercel host", () => {
    // @ts-expect-error — test mutates env; Node typings mark NODE_ENV read-only
    process.env.NODE_ENV = "production";
    expect(resolveRepVideoPipelineWorkerUrl()).toBeNull();
  });
});
