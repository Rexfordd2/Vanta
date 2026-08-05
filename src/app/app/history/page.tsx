import { redirect } from "next/navigation";
import { BRAND } from "@/config/brand";

export const metadata = { title: BRAND.nav.athlete.progress };

/**
 * /app/history
 *
 * `/app/progress` is the single athlete rep-history surface — the bottom-tab
 * label for it is "History" (see BRAND.nav.athlete.progress), so athletes and
 * coaches reasonably reach for /app/history and previously hit a 404.
 *
 * This route exists only to keep that guess working. It resolves inside the
 * middleware-protected /app segment, so unauthenticated traffic is sent to
 * /login?next=/app/history and never reaches the redirect.
 */
export default function HistoryPage() {
  redirect("/app/progress");
}
