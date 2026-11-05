export type ClerkEmailAddress = {
  id: string;
  emailAddress: string;
  verification?: { status?: string | null } | null;
};

/**
 * The verified primary address from the Clerk Backend user.
 * Session claims are not a source of email. A missing or unverified
 * address returns null so provisioning fails closed.
 */
export function verifiedClerkPrimaryEmail(user: {
  primaryEmailAddressId?: string | null;
  emailAddresses?: ClerkEmailAddress[] | null;
}): string | null {
  const primary = user.emailAddresses?.find((item) => item.id === user.primaryEmailAddressId);
  const email = primary?.emailAddress?.trim().toLowerCase() ?? "";
  if (!email.includes("@")) return null;
  if (primary?.verification?.status !== "verified") return null;
  return email;
}
