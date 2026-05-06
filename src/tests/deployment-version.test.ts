import { describe, it, expect, afterEach } from "vitest";
import { resolveDeploymentAppVersion } from "@/lib/server/deployment-version";
import pkg from "../../package.json";

describe("resolveDeploymentAppVersion", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_APP_VERSION;
    delete process.env.APP_COMMIT_SHA;
    delete process.env.VERCEL_GIT_COMMIT_SHA;
  });

  it("prefers NEXT_PUBLIC_APP_VERSION over SHA env vars", () => {
    process.env.NEXT_PUBLIC_APP_VERSION = "public-1";
    process.env.APP_COMMIT_SHA = "app-sha";
    process.env.VERCEL_GIT_COMMIT_SHA = "vercel-sha";
    expect(resolveDeploymentAppVersion()).toBe("public-1");
  });

  it("uses APP_COMMIT_SHA when NEXT_PUBLIC is unset", () => {
    process.env.APP_COMMIT_SHA = "deadbeef";
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    expect(resolveDeploymentAppVersion()).toBe("deadbeef");
  });

  it("uses VERCEL_GIT_COMMIT_SHA when others are unset", () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "vercelcafe";
    expect(resolveDeploymentAppVersion()).toBe("vercelcafe");
  });

  it("falls back to package.json version locally", () => {
    expect(resolveDeploymentAppVersion()).toBe(pkg.version);
  });
});
