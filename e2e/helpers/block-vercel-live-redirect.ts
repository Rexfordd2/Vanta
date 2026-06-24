import type { Page } from "@playwright/test";

/**
 * Vercel Deployment Protection injects vercel.live scripts that can rewrite the
 * browser origin to a per-deployment URL (stale code) even when tests start on
 * the vanta-beta alias. Abort those requests so smoke stays on canonical host.
 */
export async function blockVercelLiveRedirect(page: Page): Promise<void> {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (
      url.includes("vercel.live") ||
      url.includes("vercel.com/_vercel/insights") ||
      url.includes("vercel-scripts.com/v1/speed-insights")
    ) {
      route.abort();
      return;
    }
    route.continue();
  });
}
