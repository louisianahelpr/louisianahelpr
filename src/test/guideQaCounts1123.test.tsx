/**
 * Guide Q&A numbers agree with the page and the guides menu (guide train p 11-23: Black Friday's "Common questions" said
 * "19 deals right now" while the menu showed 61; the 19 was the Top deals cards alone, the 61 also counts the Discount
 * codes and Sales the page lists under them).
 *   1. Black Friday and Cyber Monday, on every day from Nov 22 to Dec 3, the page rendered on that day: the answer to
 *      "What <day> deals are on this page?" names its total and its three parts, the total equals the guides menu's
 *      number (railCounts.ts dealDayCount) and each part equals the page's own section count (Top deals, Discount codes,
 *      Sales). Nov 30 is in the range on purpose: XTRATUF's Top deal ends with its store code (Nov 29), which the Q&A
 *      did not count before (measured 2026-11-23 for Nov 30: it said 19 while the page showed 18).
 *   2. The crawler's copy (api/share.ts, the pre-JS body, from seo-data's deal rows and dealParts) is word for word the
 *      in-page Q&A on each of those days, and its FAQPage JSON-LD the same words.
 *   3. Small Business Saturday: the answer names what its number counts (the 25 Days sponsors; the menu adds the
 *      approved Featured local businesses, a live read the pre-JS body cannot make), and the number is the sponsors'.
 *
 * @mutate src/lib/guideQa.mjs |   const total = live.length + steals + codes + sales; |   const total = live.length + steals;
 * @mutate src/pages/info/giftGuides/GiftGuideDeals.tsx | listed={{ ...dealDayParts(day.id, deals, today), storeCodes: STORE_CODES }} | listed={{ codes: 0, sales: 0 }}
 * @mutate src/pages/info/giftGuides/GiftGuideDeals.tsx | listed={{ ...dealDayParts(day.id, deals, today), storeCodes: STORE_CODES }} | listed={{ ...dealDayParts(day.id, deals, today) }}
 * @mutate src/prerender/seoData.ts | deals: dealList, dealParts: dealPartsTable(), dealLists | deals: dealList, dealLists
 * @mutate src/prerender/seoData.ts | dealEnds(d as Deal, STORE_CODES) ?? "" | d.ends ?? ""
 * @mutate api/share.ts | today, dealPartsOn(d.dealParts?.[slug], today)); | today, { codes: 0, sales: 0 });
 * @mutate src/lib/guideQa.mjs | `The ${plural(rows.length, "Louisiana business", "Louisiana businesses")} that sponsor ${TWENTY_FIVE_DAYS.name}, including | `${plural(rows.length, "Louisiana business", "Louisiana businesses")}, including
 */
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { resolve } from "node:path";
import DEALS from "@/content/giftGuideDeals.json";
import { DEAL_EVENTS, type Deal } from "@/content/giftGuideDeals.mjs";
import { isLiveGuide } from "@/content/giftGuideLive.mjs";

/** Days Cyber Monday's page listed something across Nov 22 - Dec 3 (12), and days it named more than one part (12): measured 11-29. */
const CHECKED_FLOOR = 10;
const PARTS_FLOOR = 10;
import { GiftGuideDeals } from "@/pages/info/giftGuides/GiftGuideDeals";
import { dealDayCount } from "@/pages/info/giftGuides/railCounts";
import { buildSeoData } from "@/prerender/seoData";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/sbsFeaturedApi", () => ({ listFeaturedLocal: async () => [], sbsLogoUrl: () => "" }));

const ROOT = resolve(__dirname, "..", "..");
const ORIGIN = "https://www.louisianahelpr.com";
let handler: { fetch: (req: Request) => Promise<Response> };

beforeAll(async () => {
  // As guideAiSearch1122.test.tsx: the generated data module is a placeholder in a test run, so the handler gets the real
  // data from the builder the build runs.
  ensureOgShellSnapshot(ROOT);
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline in this test"); }));
  const data = await buildSeoData();
  vi.doMock(resolve(ROOT, "scripts/generated/seo-data.js"), () => ({ SEO_DATA: data }));
  const sharePath = ["..", "..", "api", "share"].join("/");
  handler = (await import(/* @vite-ignore */ sharePath)).default;
}, 120_000);

afterEach(cleanup);

const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const crawlerQa = async (id: string) => {
  const doc = await (await handler.fetch(new Request(`${ORIGIN}/api/share?_og=page&_id=${id}`))).text();
  const sec = /<section id="guide-qa"[\s\S]*?<\/section>/.exec(doc)?.[0] ?? "";
  const qa = [...sec.matchAll(/<dt>([\s\S]*?)<\/dt><dd>([\s\S]*?)<\/dd>/g)].map((m) => ({ q: decode(m[1]), a: decode(m[2]) }));
  const ld = [...doc.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]) as { "@type"?: string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] })
    .find((b) => b["@type"] === "FAQPage");
  return { qa, ld: (ld?.mainEntity ?? []).map((e) => ({ q: e.name, a: e.acceptedAnswer.text })) };
};
const pageQa = (box: HTMLElement) =>
  [...box.querySelectorAll("[data-guide-qa] [data-guide-qa-item]")].map((x) => ({ q: x.querySelector("dt")!.textContent!, a: x.querySelector("dd")!.textContent! }));
const sectionCount = (box: HTMLElement, sub: string) => {
  const n = box.querySelector(`[data-gift-deal-sub="${sub}"] [data-gift-section-count]`);
  return n ? Number(/\d+/.exec(n.textContent!)![0]) : 0;
};
/** The steals' category sections together (owner pop-up 11-24: "Toys & Kids (22)" and the rest). */
const stealsCount = (box: HTMLElement) =>
  [...box.querySelectorAll('[data-gift-deal-sub^="steals-"] [data-gift-section-count]')].reduce((n, x) => n + Number(/\d+/.exec(x.textContent!)![0]), 0);
/** "61 right now: 19 big store sales, 14 discount codes and 28 sales." or "9 big store sales right now." -> the numbers it names. */
const named = (a: string) => {
  const part = (re: RegExp) => Number(re.exec(a)?.[1] ?? 0);
  const parts = { deals: part(/(\d+) big store sales?\b/), steals: part(/(\d+) steals?\b/), codes: part(/(\d+) discount codes?\b/), sales: part(/(\d+) sales?\b/) };
  const total = /^(\d+) right now: /.exec(a) ? Number(/^(\d+)/.exec(a)![1]) : parts.deals + parts.steals + parts.codes + parts.sales;
  return { total, ...parts };
};

describe("guide Q&A numbers agree with the page and the menu (train p 11-23)", () => {
  // Owner 2026-11-29: Black Friday and Small Business Saturday are over (giftGuideLive.mjs ENDED_PAGES_1129); Cyber
  // Monday keeps the check, and Small Business Saturday's own answer check is retired with its page.
  it("Cyber Monday: total = the menu's number, parts = the page's sections, crawler = page, day by day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    let checked = 0;
    let partsNamed = 0;
    for (let d = 22; d <= 33; d++) {
      const ymd = d <= 30 ? `2026-11-${d}` : `2026-12-0${d - 30}`;
      // Noon in Louisiana: the page, its Q&A (which reads the clock) and the crawler's copy all see this day.
      vi.setSystemTime(new Date(`${ymd}T18:00:00Z`));
      for (const day of DEAL_EVENTS.filter((e) => e.kind === "deals" && isLiveGuide(e.id))) {
        const { container } = render(<MemoryRouter><GiftGuideDeals day={day} now={new Date(`${ymd}T18:00:00Z`)} /></MemoryRouter>);
        await waitFor(() => {
          expect(container.querySelector("[data-gift-deal-sections], [data-gift-deals-none]")).not.toBeNull();
          expect(container.querySelector("[data-guide-qa] [data-guide-qa-item]")).not.toBeNull();
        });
        const qa = pageQa(container);
        const onPage = qa.find((x) => x.q === `What ${day.holiday ? day.title.toLowerCase() : day.title} deals are on this page?`);
        expect(onPage, `${day.id} on ${ymd}: no "on this page" question`).toBeTruthy();
        const page = { deals: sectionCount(container, "deals"), steals: stealsCount(container), codes: sectionCount(container, "codes"), sales: sectionCount(container, "sales") };
        const menu = dealDayCount(day.id, DEALS as Deal[], ymd);
        expect(page.deals + page.steals + page.codes + page.sales, `${day.id} on ${ymd}: page vs menu`).toBe(menu);
        if (menu > 0) {
          const n = named(onPage!.a);
          expect(n, `${day.id} on ${ymd}: "${onPage!.a}"`).toEqual({ total: menu, ...page });
          if ([page.deals, page.steals, page.codes, page.sales].filter(Boolean).length > 1) partsNamed++;
          checked++;
        } else {
          expect(onPage!.a).toMatch(/have ended\.$/);
        }
        // The crawler's copy is the same words, and its FAQPage JSON-LD too.
        const crawler = await crawlerQa(`gift-guides/${day.id}`);
        expect(crawler.qa, `${day.id} on ${ymd}: crawler vs page`).toEqual(qa);
        expect(crawler.ld).toEqual(qa);
        cleanup();
      }
    }
    expect(checked).toBeGreaterThan(CHECKED_FLOOR);
    expect(partsNamed).toBeGreaterThan(PARTS_FLOOR);
  }, 120_000);
});
