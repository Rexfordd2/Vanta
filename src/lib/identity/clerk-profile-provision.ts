const PROFILE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ClerkProvisionPayload = {
  p_issuer: string;
  p_clerk_sub: string;
  p_email: string;
  p_full_name: string;
};

/**
 * Body for provision_clerk_profile. Email must already be the verified
 * Clerk Backend primary address. There is no role field.
 */
export function clerkProvisionPayload(input: {
  issuer: string;
  clerkSub: string;
  email: string;
  fullName: string;
}): ClerkProvisionPayload {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@") || email.endsWith("@users.vanta.invalid")) {
    throw new Error("verified email missing");
  }
  if (!input.clerkSub || input.clerkSub.includes("@")) {
    throw new Error("clerk subject refused");
  }
  if (!input.issuer.trim()) {
    throw new Error("clerk issuer missing");
  }
  return {
    p_issuer: input.issuer.trim(),
    p_clerk_sub: input.clerkSub,
    p_email: email,
    p_full_name: input.fullName.trim() || "Vanta athlete",
  };
}

/**
 * A provisioning HTTP response is not proof that the email was stored.
 * The profile id and the email read back from the database must match.
 */
export function verifiedProfileWrite(input: {
  profileId: unknown;
  storedEmail: unknown;
  expectedEmail: string;
}): { ok: true; profileId: string } | { ok: false; error: "profile-provision-failed" } {
  const expected = input.expectedEmail.trim().toLowerCase();
  if (typeof input.profileId !== "string" || !PROFILE_UUID.test(input.profileId)) {
    return { ok: false, error: "profile-provision-failed" };
  }
  if (typeof input.storedEmail !== "string" || input.storedEmail.trim().toLowerCase() !== expected) {
    return { ok: false, error: "profile-provision-failed" };
  }
  if (input.storedEmail.trim().toLowerCase().endsWith("@users.vanta.invalid")) {
    return { ok: false, error: "profile-provision-failed" };
  }
  return { ok: true, profileId: input.profileId };
}
