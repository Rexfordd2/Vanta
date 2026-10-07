import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import {
  VANTA_IMAGE_SECURITY_POLICY,
  assertImageConfigMatchesPolicy,
  isForbiddenOptimizerImageUrl,
} from "@/lib/security/image-policy";
import { scrubProps } from "@/lib/server/analytics-sanitize";
import { scrubLogFields } from "@/lib/server/log-sanitize";

describe("Vanta image security policy (Option A)", () => {
  it("next.config disables the image optimizer and forbids remote allowlists", () => {
    const images = nextConfig.images ?? {};
    assertImageConfigMatchesPolicy(images);
    expect(images.unoptimized).toBe(true);
    expect(images.remotePatterns ?? []).toEqual([]);
    expect(images.dangerouslyAllowSVG).toBe(false);
    expect(VANTA_IMAGE_SECURITY_POLICY.optimizerEnabled).toBe(false);
    expect(VANTA_IMAGE_SECURITY_POLICY.runtimeSharpReachable).toBe(false);
  });

  it("denies arbitrary remote hosts for the optimizer path", () => {
    expect(
      isForbiddenOptimizerImageUrl("https://evil.example/pwn.png")
    ).toBe(true);
    expect(
      isForbiddenOptimizerImageUrl("https://cdn.attacker.test/a.jpg?x=1")
    ).toBe(true);
  });

  it("rejects user-provided absolute URLs for the optimizer", () => {
    expect(
      isForbiddenOptimizerImageUrl(
        "https://user-controlled.example.com/avatar.png"
      )
    ).toBe(true);
    expect(isForbiddenOptimizerImageUrl("//cdn.example/x.webp")).toBe(true);
  });

  it("rejects private signed video/thumbnail URLs for public optimization", () => {
    expect(
      isForbiddenOptimizerImageUrl(
        "https://puwjpnmlfwaxtrjtxxsj.supabase.co/storage/v1/object/sign/rep-thumbnails/a/b.png?token=secret"
      )
    ).toBe(true);
    expect(
      isForbiddenOptimizerImageUrl(
        "https://storage.example.com/rep-videos/clip.mp4?X-Amz-Signature=abc"
      )
    ).toBe(true);
    expect(VANTA_IMAGE_SECURITY_POLICY.allowPrivateSignedUrlsInOptimizer).toBe(
      false
    );
  });

  it("allows same-origin static paths only (still served unoptimized)", () => {
    expect(isForbiddenOptimizerImageUrl("/brand/logo.png")).toBe(false);
    expect(isForbiddenOptimizerImageUrl("/favicon.ico")).toBe(false);
  });

  it("documents SVG policy as denied for optimizer dangerous flags", () => {
    expect(VANTA_IMAGE_SECURITY_POLICY.dangerouslyAllowSVG).toBe(false);
    expect(nextConfig.images?.dangerouslyAllowSVG).toBe(false);
    expect(nextConfig.images?.contentDispositionType).toBe("attachment");
  });

  it("matches documented /_next/image security decision (optimizer off)", () => {
    expect(VANTA_IMAGE_SECURITY_POLICY.remediation).toBe(
      "option_a_unoptimized"
    );
    expect(nextConfig.images?.unoptimized).toBe(true);
  });

  it(
    "has no direct client Sharp import in source",
    () => {
      const root = path.join(process.cwd(), "src");
      const stack = [root];
      const offenders: string[] = [];
      while (stack.length) {
        const dir = stack.pop()!;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name === "node_modules" || entry.name === ".next") continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
            continue;
          }
          if (!/\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
          const text = fs.readFileSync(full, "utf8");
          if (
            /from\s+['"]sharp['"]/.test(text) ||
            /require\(\s*['"]sharp['"]\s*\)/.test(text)
          ) {
            offenders.push(path.relative(process.cwd(), full));
          }
        }
      }
      expect(offenders).toEqual([]);
    },
    20_000
  );

  it("does not import next/image anywhere in the app source", () => {
    const root = path.join(process.cwd(), "src");
    const stack = [root];
    const offenders: string[] = [];
    while (stack.length) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
          continue;
        }
        if (!/\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
        const text = fs.readFileSync(full, "utf8");
        if (/from\s+['"]next\/image['"]/.test(text)) {
          offenders.push(path.relative(process.cwd(), full));
        }
      }
    }
    expect(offenders).toEqual([]);
  }, 20_000);

  it("keeps image and signed asset URLs out of analytics props", () => {
    const scrubbed = scrubProps({
      imageUrl: "https://cdn.example/a.png",
      thumbnailUrl:
        "https://puwjpnmlfwaxtrjtxxsj.supabase.co/storage/v1/object/sign/x?token=s",
      artworkUrl: "https://i.scdn.co/image/ab",
      reason: "ok",
    });
    expect(scrubbed.imageUrl).toBeUndefined();
    expect(scrubbed.thumbnailUrl).toBeUndefined();
    expect(scrubbed.artworkUrl).toBeUndefined();
    expect(scrubbed.reason).toBe("ok");
  });

  it("keeps image and signed asset URLs out of log fields", () => {
    const scrubbed = scrubLogFields({
      signedUrl: "https://storage.example.com/clip.mp4?token=secret",
      imageUrl: "https://cdn.example/a.png",
      note: "fetch https://x.supabase.co/storage/v1/object/sign/rep-thumbnails/a?token=abc",
      phase: "ready",
    });
    expect(scrubbed.signedUrl).toBeUndefined();
    expect(scrubbed.imageUrl).toBeUndefined();
    expect(String(scrubbed.note)).not.toContain("token=");
    expect(scrubbed.phase).toBe("ready");
  });

  it("package.json has no direct sharp dependency", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    );
    expect(pkg.dependencies?.sharp).toBeUndefined();
    expect(pkg.devDependencies?.sharp).toBeUndefined();
    expect(VANTA_IMAGE_SECURITY_POLICY.sharpDirectDependency).toBe(false);
  });
});
