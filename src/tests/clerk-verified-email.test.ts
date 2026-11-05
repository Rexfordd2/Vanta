import { describe, expect, it } from "vitest";
import { verifiedClerkPrimaryEmail } from "@/lib/identity/clerk-verified-email";

describe("verified Clerk primary email", () => {
  it("accepts the verified primary address", () => {
    expect(
      verifiedClerkPrimaryEmail({
        primaryEmailAddressId: "idn_1",
        emailAddresses: [
          {
            id: "idn_1",
            emailAddress: "Athlete.A+clerk_test@example.com",
            verification: { status: "verified" },
          },
        ],
      }),
    ).toBe("athlete.a+clerk_test@example.com");
  });

  it("rejects a missing or unverified primary address", () => {
    expect(verifiedClerkPrimaryEmail({ primaryEmailAddressId: null, emailAddresses: [] })).toBeNull();
    expect(
      verifiedClerkPrimaryEmail({
        primaryEmailAddressId: "idn_1",
        emailAddresses: [
          { id: "idn_1", emailAddress: "athlete@example.com", verification: { status: "unverified" } },
        ],
      }),
    ).toBeNull();
  });
});
