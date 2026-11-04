"use client";

import { SignOutButton } from "@clerk/nextjs";
import { logoutAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";

/** Clears the Clerk browser session when Clerk is configured. */
export function SignOutControl() {
  const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  const clerkReady = clerkKey.startsWith("pk_test_") || clerkKey.startsWith("pk_live_");

  if (clerkReady) {
    return (
      <SignOutButton redirectUrl="/">
        <Button type="button" variant="ghost" fullWidth>
          Sign out
        </Button>
      </SignOutButton>
    );
  }

  return (
    <form action={logoutAction} className="w-full">
      <Button type="submit" variant="ghost" fullWidth>
        Sign out
      </Button>
    </form>
  );
}
