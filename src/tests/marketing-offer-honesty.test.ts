import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import BetaPage from "@/app/(marketing)/beta/page";
import SampleBreakdownPage from "@/app/(marketing)/sample-breakdown/page";
import {
  getBillingReadiness,
  getFoundingCoachPlan,
  getPublicPriceCopy,
} from "@/modules/billing/plans";
import { readFileSync } from "node:fs";

afterEach(() => {
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY;
});

describe("coach offer copy", () => {
  it("calls the price planned and offers no checkout while billing is off", () => {
    const html = renderToStaticMarkup(createElement(BetaPage));
    expect(html).toContain("$149/mo planned");
    expect(html).toContain("Checkout is not open yet");
    expect(html).toContain("free and does not start a charge");
    expect(html).not.toMatch(/Start with Founding Coach|send payment details/);
  });

  it("drops the planned wording only when checkout can really be created", () => {
    const plan = getFoundingCoachPlan();
    expect(getPublicPriceCopy(plan, getBillingReadiness()).price).toBe("$149/mo planned");
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY = "price_x";
    expect(getPublicPriceCopy(plan, getBillingReadiness()).price).toBe("$149/mo");
  });

  it("uses the same wording on the homepage", () => {
    const home = readFileSync("src/app/(marketing)/page.tsx", "utf8");
    expect(home).toContain("{priceCopy.price}");
    expect(home).toContain("{priceCopy.note}");
  });
});

describe("sample breakdown", () => {
  it("says up front that the athlete and numbers are made up", () => {
    const html = renderToStaticMarkup(createElement(SampleBreakdownPage));
    const notice = html.indexOf("This is a made-up example");
    expect(notice).toBeGreaterThan(-1);
    expect(notice).toBeLessThan(html.indexOf("Mason Reed"));
    expect(html).not.toMatch(/believable|High-confidence|Good enough to trust/i);
  });
});
