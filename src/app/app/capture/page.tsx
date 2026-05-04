import { redirect } from "next/navigation";

export const metadata = { title: "Grade a Clip" };

/**
 * /app/capture → /app/grade
 *
 * Permanently redirect to the new Grade Clip hub. Query params (movement,
 * retryOf) are not forwarded by Next.js redirect() but the grade page
 * reads the same params so bookmarked direct-links still work.
 */
export default function CapturePage() {
  redirect("/app/grade");
}
