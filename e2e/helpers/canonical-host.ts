import { expect, type Page } from "@playwright/test";

export function canonicalHostFromBaseUrl(baseUrl: string): string {
  return new URL(baseUrl).host;
}

export function assertCanonicalHost(
  pageUrl: string,
  baseUrl: string,
  stepLabel: string
): void {
  const host = new URL(pageUrl).host;
  const expected = canonicalHostFromBaseUrl(baseUrl);
  if (host !== expected) {
    throw new Error(
      `Production smoke left canonical host at ${stepLabel}: expected ${expected}, got ${host} (${pageUrl})`
    );
  }
}

export async function expectCanonicalHost(
  page: Page,
  baseUrl: string,
  stepLabel: string
): Promise<void> {
  assertCanonicalHost(page.url(), baseUrl, stepLabel);
  expect(new URL(page.url()).host).toBe(canonicalHostFromBaseUrl(baseUrl));
}
