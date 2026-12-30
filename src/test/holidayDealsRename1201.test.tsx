/**
 * Holiday Deals (owner pop-up 2026-11-30: "Rename to Holiday Deals"; lead brief holiday-deals-1201). From Dec 1 the page
 * at /gift-guides/cyber-monday (same address: pins and posts link there) is "Holiday Deals" everywhere it shows, and
 * carries only deals still running:
 *   - its banner, <title>, og/twitter title, the guides menu row, the search entry, the landing feature, its link
 *     preview and its pin cover all say Holiday Deals, and none of them says Cyber Monday;
 *   - no card in its data ended before Dec 1 (the deals that ended Nov 30 are gone from scripts/gift-guide-deals-1121.json
 *     and the shipped src/content/giftGuideDeals.json), and the page drawn on today's Louisiana day shows no card,
 *     code or sale whose end day is before today;
 *   - no card, code or sale it shows says "Cyber Monday", "tonight" or "today only".
 *   - Brooklinen needs BFCM26 at checkout; Ring Concierge ends Dec 1 everywhere (its card, and its feed sale row through
 *     giftGuideOfferCopy.mjs SALE_ENDS).
 *
 * @mutate src/content/giftGuideDeals.mjs | pageTitle: "Holiday Deals", lead: "the best", | pageTitle: "Cyber Monday Deals", lead: "the best",
 * @mutate src/content/guideSearch.mjs | "cyber-monday": "Holiday deals 2026 + discount codes \| Louisiana Helpr", | "cyber-monday": "Cyber Monday deals 2026 + discount codes \| Louisiana Helpr",
 * @mutate src/content/giftGuideDeals.mjs | return today >= HOLIDAY_DEALS_FROM ? DEALS_WORDS.laterTitle | return today > HOLIDAY_DEALS_FROM ? DEALS_WORDS.laterTitle
 * @mutate src/content/giftGuides.ts | { id: "cyber-monday", label: dealsPageName("Holiday Deals") } | { id: "cyber-monday", label: "Cyber Monday" }
 * @mutate src/content/giftGuideCodes.json | "offer":"Extra 5% off items | "offer":"Extra 5% off for Cyber Monday items
 * @mutate src/lib/giftGuideOfferCopy.mjs | "https://mavely.app.link/KnQZI4HQa8b": "2026-12-01", | "https://mavely.app.link/KnQZI4HQa8b": "2026-12-02",
 * @mutate src/lib/guideQa.mjs | const qa = day.holiday ? [] : | const qa = false ? [] :
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import DEALS from "@/content/giftGuideDeals.json";
import { DEALS_COVER, HOLIDAY_DEALS_FROM, dealDay, dealsIn, dealsTitle, louisianaDay, type Deal } from "@/content/giftGuideDeals.mjs";
import { STORE_CODES, dealDayLists } from "@/content/giftGuideDealCounts";
import { offerOnly } from "@/lib/giftGuideOfferCopy.mjs";
import { dealDayPageMeta } from "@/lib/giftGuidePageMeta.mjs";
import { giftGuides as G } from "@/content/giftGuides";
import { dealsDayQa } from "@/lib/guideQa.mjs";
import { dealsPageName } from "@/lib/guideSeason.mjs";
import { GiftGuideDeals } from "@/pages/info/giftGuides/GiftGuideDeals";

const ID = "cyber-monday";
const DAY = dealDay(ID)!;
const deals = DEALS as Deal[];
const SOURCE = JSON.parse(readFileSync("scripts/gift-guide-deals-1121.json", "utf8")) as { deals: Deal[] };
const OLD_WORDS = /cyber monday|tonight|today only/i;

afterEach(() => cleanup());

describe("Holiday Deals: the renamed page's title", () => {
  it("is Holiday Deals in its banner, <title>, og title, menu, search entry and landing feature", () => {
    expect(DAY.pageTitle).toBe("Holiday Deals");
    const meta = dealDayPageMeta(DAY);
    expect(meta.title).toMatch(/^Holiday deals 2026/);
    expect(meta.ogTitle).toBe("Holiday Deals");
    expect(meta.canonical).toMatch(/\/gift-guides\/cyber-monday$/);
    for (const s of [DAY.pageTitle, DAY.description, DAY.before, DAY.on, DAY.after, meta.title, meta.description, meta.ogTitle, meta.ogDescription]) expect(s).not.toMatch(/cyber/i);
    expect(G.sideDeals.find((d) => d.id === ID)?.label).toBe("Holiday Deals");
    expect(dealsTitle(HOLIDAY_DEALS_FROM)).toBe("Holiday Deals");
    expect(DEALS_COVER).toBe("/gift-guides/deals/holiday-deals.webp");
    const catalog = readFileSync("src/content/giftGuideCatalog.ts", "utf8");
    // Owner 2026-12-29 ("Christmas is over"): the landing says Holiday deals in season, plain Deals after it (guideSeason.mjs).
    expect(catalog).toContain('{ to: "/gift-guides/cyber-monday", get title() { return guideSeasonOver() ? "Deals" : "Holiday deals"; },');
    expect(dealsPageName("Holiday Deals", new Date("2026-12-28T18:00:00Z"))).toBe("Holiday Deals");
    expect(dealsPageName("Holiday Deals", new Date("2026-12-29T18:00:00Z"))).toBe("Deals");
    expect(readFileSync("scripts/gift-guide-wide-og.py", "utf8")).toContain('"cyber-monday": ("/gift-guides/cyber-monday", "red", "the best", "Holiday Deals"),');
  });

  it("its questions never ask when Cyber Monday is", () => {
    const qa = dealsDayQa(ID, deals, HOLIDAY_DEALS_FROM, { codes: 1, sales: 1, storeCodes: STORE_CODES });
    expect(qa.length).toBeGreaterThan(1);
    expect(qa.map((x) => `${x.q} ${x.a}`).join(" ")).not.toMatch(/cyber monday|when is/i);
  });
});

describe("Holiday Deals: only deals still running", () => {
  it("no card in its data ended before Dec 1 (source and shipped file)", () => {
    const shipped = dealsIn(deals, ID);
    const source = SOURCE.deals.filter((d) => d.event === ID);
    expect(shipped.length).toBeGreaterThan(10);
    expect(source.length).toBe(shipped.length);
    const ended = (list: Deal[]) => list.filter((d) => d.ends && d.ends < "2026-12-01").map((d) => `${d.brand} ${d.ends}`);
    expect(ended(shipped)).toEqual([]);
    expect(ended(source)).toEqual([]);
  });

  it("no card, code or sale it lists on Dec 1 says Cyber Monday, tonight or today only", () => {
    const l = dealDayLists(ID, deals, HOLIDAY_DEALS_FROM);
    expect(l.deals.length + l.codes.length + l.sales.length).toBeGreaterThan(20);
    const words = [...l.deals.map((d) => `${d.brand}: ${d.deal}`), ...l.codes.map((c) => `${c.store}: ${offerOnly(c.offer)}`), ...l.sales.flatMap((s) => s.sales.map((x) => `${s.store}: ${offerOnly(x.offer)}`))];
    expect(words.filter((w) => OLD_WORDS.test(w))).toEqual([]);
  });

  it("Brooklinen carries BFCM26 and Ring Concierge ends Dec 1 everywhere", () => {
    const l = dealDayLists(ID, deals, HOLIDAY_DEALS_FROM);
    expect(l.deals.find((d) => d.brand === "Brooklinen")?.code).toBe("BFCM26");
    expect(l.deals.find((d) => d.brand === "Ring Concierge")?.ends).toBe("2026-12-01");
    const ring = l.sales.find((s) => s.store === "Ring Concierge")?.sales ?? [];
    expect(ring.every((x) => x.ends === "2026-12-01")).toBe(true);
  });

  // The words a shopper sees on the page drawn on `now`'s Louisiana day (its <style> blocks carry CSS comments, not words),
  // and every "Ends <day>" or "<day> – <day>" it shows, read back to a date in this season (Nov/Dec 2026).
  const shownOn = (container: HTMLElement) => {
    for (const s of container.querySelectorAll("style")) s.remove();
    const text = container.textContent ?? "";
    const MONTHS: Record<string, string> = { Nov: "11", Dec: "12" };
    const shown = [...text.matchAll(/(?:Ends |– )(Nov|Dec) (\d{1,2})(?!\d)/g)].map((m) => `2026-${MONTHS[m[1]]}-${m[2].padStart(2, "0")}`);
    return { text, shown };
  };

  // Pinned to the page's first Holiday day (noon in Louisiana), so the store-sales cards it must show cannot run out:
  // from Dec 7 every store-sale card on this page has ended (their own end days), which is the page working, not a fault.
  it("the page drawn on its first Holiday day shows store sales, no end day before that day, and Holiday words only", async () => {
    const now = new Date(`${HOLIDAY_DEALS_FROM}T18:00:00Z`);
    const day = louisianaDay(now);
    expect(day).toBe(HOLIDAY_DEALS_FROM);
    const { container } = render(<MemoryRouter><GiftGuideDeals day={DAY} now={now} /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-gift-deal-sections], [data-gift-deals-none]")).not.toBeNull());
    // Wait for the cards themselves (the deals file loads after the first paint), never for the loading line to go.
    await waitFor(() => expect(container.querySelector("[data-gift-deal-list]")).not.toBeNull());
    const { text, shown } = shownOn(container);
    expect(text).toMatch(/Biggest store sales/);
    expect(text).not.toMatch(OLD_WORDS);
    expect(text).not.toMatch(/black friday/i);
    expect(shown.length).toBeGreaterThan(10);
    expect(shown.filter((d) => d < day)).toEqual([]);
  });

  it("the page drawn on today's Louisiana day shows no end day before today, and Holiday words only", async () => {
    const today = louisianaDay(new Date());
    const { container } = render(<MemoryRouter><GiftGuideDeals day={DAY} /></MemoryRouter>);
    // The deals file has loaded: the page is drawn and its loading line (on screen until the file answers) is gone, in
    // one wait. It did not fail, so every card the file still has for today is on the page.
    await waitFor(() => {
      expect(container.querySelector("[data-gift-deal-sections], [data-gift-deals-none]")).not.toBeNull();
      expect(container.querySelector("[data-gift-deals-loading]")).toBeNull();
    });
    expect(container.querySelector("[data-gift-load-error]")).toBeNull();
    const { text, shown } = shownOn(container);
    expect(text).not.toMatch(OLD_WORDS);
    expect(text).not.toMatch(/black friday/i);
    expect(shown.filter((d) => d < today)).toEqual([]);
  });
});
