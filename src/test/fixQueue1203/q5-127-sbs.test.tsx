/**
 * Fix queue 2026-12-03, Q5-127 FTU-1494 (review 12-5): the Shop Small review panel on /admin/sponsors told the owner
 * approved listings show on /gift-guides/25-days-sponsors#louisiana-shops. They do not: SmallBizLocal (the only reader
 * of listFeaturedLocal) mounts only on GiftGuideDeals' small-business-saturday page, which ended 11-29 and 301s away.
 * The panel now says Shop Small is over and approved listings no longer show, names no page, and shows only while a
 * request is waiting. The last test pins the facts the sentence rests on, so mounting the listings anywhere again turns
 * it red until the panel's words are changed with it.
 *
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx |   if (q.isPending \|\| (q.isSuccess && pending.length === 0)) return null; |   if (q.isPending \|\| (q.isSuccess && rows.length === 0)) return null;
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx | Shop Small is over. Approved listings no longer show on the site. | Approved ones show on 25 Days sponsors, Louisiana shops.
 * @mutate src/content/giftGuideLive.mjs | , "small-business-saturday": "25-days-sponsors?from=sbs#louisiana-shops" }; | };
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { ENDED_PAGES_1129 } from "@/content/giftGuideLive.mjs";
import { DEAL_EVENTS } from "@/content/giftGuideDeals.mjs";
import { blankComments } from "../helpers/blankNonCode";
import { walkSource } from "../helpers/walkSource";

const base = { town: "Lafayette", category: "Gifts", deal: null, link: null, contact_email: "a@example.com", has_logo: false, created_at: "2026-11-21T12:00:00Z", reviewed_at: "2026-11-22T12:00:00Z" };
let rows: Record<string, unknown>[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (fn: string) => Promise.resolve(fn === "sbs_admin_list" ? { data: rows, error: null } : { data: null, error: null }) },
}));
import { SbsReviewPanel } from "@/pages/admin/sponsors/SbsReviewPanel";

const ROOT = resolve(__dirname, "../../..");
const mount = () => render(<QueryClientProvider client={new QueryClient()}><SbsReviewPanel /></QueryClientProvider>);
const settle = () => new Promise((r) => setTimeout(r, 20));

afterEach(cleanup);

describe("FTU-1494: the Shop Small panel tells the truth and stays out of the way", () => {
  it("with a request waiting it says Shop Small is over, approved listings no longer show, and links no guide page", async () => {
    rows = [{ ...base, id: "p1", business_name: "Cajun Candles", status: "pending", reviewed_at: null }, { ...base, id: "a1", business_name: "Bayou Soap", status: "approved" }];
    const { container } = mount();
    await screen.findByText("Cajun Candles");
    expect(container.querySelector("[data-admin-sbs-ended]")?.textContent).toBe(
      'Free "Featured local" listings. Shop Small is over. Approved listings no longer show on the site. The email is private.',
    );
    expect(container.querySelector('[data-admin-sbs-review] a[href*="gift-guides"]')).toBeNull();
    expect(container.textContent).not.toMatch(/Approved ones show on/);
  });

  it("is hidden when nothing is waiting, even with reviewed listings", async () => {
    rows = [{ ...base, id: "a1", business_name: "Cajun Candles", status: "approved" }, { ...base, id: "r1", business_name: "Bayou Soap", status: "rejected" }];
    const { container } = mount();
    await settle();
    expect(container.querySelector("[data-admin-sbs-review]")).toBeNull();
    rows = [];
    cleanup();
    const again = mount();
    await settle();
    expect(again.container.querySelector("[data-admin-sbs-review]")).toBeNull();
  });

  it("the sentence holds: SmallBizLocal mounts only on the ended small-business-saturday deals page", () => {
    const files = walkSource([resolve(ROOT, "src")]).filter((f) => !/\.test\.tsx?$|\/src\/test\//.test(f));
    expect(files.length).toBeGreaterThan(800);
    const mounts = files
      .filter((f) => /import\(\s*["'][^"']*SmallBizLocal["']\s*\)|from\s+["'][^"']*SmallBizLocal["']|import\s+["'][^"']*SmallBizLocal["']/.test(blankComments(readFileSync(f, "utf8"))))
      .map((f) => relative(ROOT, f));
    expect(mounts).toEqual(["src/pages/info/giftGuides/GiftGuideDeals.tsx"]);
    const deals = blankComments(readFileSync(resolve(ROOT, "src/pages/info/giftGuides/GiftGuideDeals.tsx"), "utf8"));
    expect(deals).toContain("<LazyLocalListings />");
    // LazyLocalListings sits in the not-"deals" branch, and the one day page of that kind is Small Business Saturday.
    expect(DEAL_EVENTS.filter((e) => e.kind !== "deals").map((e) => e.id)).toEqual(["small-business-saturday"]);
    expect((ENDED_PAGES_1129 as Record<string, string>)["small-business-saturday"]).toBeTruthy();
    const vercel = JSON.parse(readFileSync(resolve(ROOT, "vercel.json"), "utf8")) as { redirects?: { source: string }[] };
    expect(vercel.redirects?.some((r) => r.source === "/gift-guides/small-business-saturday")).toBe(true);
  });
});
