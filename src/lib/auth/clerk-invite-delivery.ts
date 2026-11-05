import "server-only";

export type ClerkInviteDelivery =
  | { ok: true; alreadyHadClerkAccount: boolean }
  | {
      ok: false;
      code: "already_registered" | "rate_limited" | "provider_failure";
      message: string;
    };

/**
 * Sends a Clerk invitation. Role and team stay in enrollment_invitations.
 * Clerk public metadata is left empty so it cannot grant a Vanta role.
 * An existing shared Clerk account is not deleted or duplicated.
 */
export async function deliverClerkEnrollmentInvite(input: {
  email: string;
  redirectUrl: string;
}): Promise<ClerkInviteDelivery> {
  if (!process.env.CLERK_SECRET_KEY?.trim()) {
    return {
      ok: false,
      code: "provider_failure",
      message: "Clerk is not configured.",
    };
  }

  try {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const client = await clerkClient();
    await client.invitations.createInvitation({
      emailAddress: input.email,
      redirectUrl: input.redirectUrl,
      ignoreExisting: false,
      publicMetadata: {},
    });
    return { ok: true, alreadyHadClerkAccount: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : "invite failed";
    const lower = message.toLowerCase();
    if (
      lower.includes("already") ||
      lower.includes("exists") ||
      lower.includes("taken")
    ) {
      return { ok: true, alreadyHadClerkAccount: true };
    }
    if (lower.includes("rate")) {
      return { ok: false, code: "rate_limited", message };
    }
    return { ok: false, code: "provider_failure", message };
  }
}
