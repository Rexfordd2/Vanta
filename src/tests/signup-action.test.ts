import { beforeEach, describe, expect, it, vi } from "vitest";

const redirectMock = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  })
);

const mockCheckDurableRateLimit = vi.hoisted(() =>
  vi.fn(async (): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number }> => ({
    allowed: true,
  }))
);

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/lib/server/durable-rate-limit", () => ({
  checkDurableRateLimit: mockCheckDurableRateLimit,
  DURABLE_AUTH_LIMITS: {
    signupAttempt: { name: "signup-attempt", windowMs: 60_000, maxRequests: 10 },
  },
}));

function makeSignupForm(overrides?: Record<string, string>): FormData {
  const formData = new FormData();
  formData.set("firstName", "Preview");
  formData.set("lastName", "Smoke");
  formData.set("email", "preview.smoke@example.com");
  formData.set("password", "VantaPreview!123");
  formData.set("role", "athlete");
  formData.set("ageBand", "18_plus");
  formData.set("termsAccepted", "true");
  formData.set("videoDataConsent", "true");
  Object.entries(overrides ?? {}).forEach(([key, value]) => formData.set(key, value));
  return formData;
}

async function expectRedirect(
  actionPromise: Promise<void>,
  expectedPath: string
): Promise<void> {
  await expect(actionPromise).rejects.toThrow(`NEXT_REDIRECT:${expectedPath}`);
}

describe("signupAction (invite-only lock)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckDurableRateLimit.mockResolvedValue({ allowed: true });
  });

  it("denies athlete self-service signup without invitation", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ role: "athlete" })),
      "/signup?error=invite-required"
    );
  }, 15_000);

  it("denies coach self-service signup without invitation", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ role: "coach" })),
      "/signup?error=invite-required"
    );
  }, 15_000);

  it("denies direct signup action regardless of role payload", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ role: "admin" })),
      "/signup?error=invite-required"
    );
  });

  it("rate-limits repeated signup attempts durably", async () => {
    mockCheckDurableRateLimit.mockResolvedValueOnce({
      allowed: false,
      retryAfterSec: 30,
    });
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(signupAction(makeSignupForm()), "/signup?error=rate-limited");
  });
});
