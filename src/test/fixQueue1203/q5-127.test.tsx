/**
 * Fix queue 2026-12-03, Q5-127 (gift guides, Holiday Hub, admin sponsors). One test per finding, named with its id;
 * copy-only and style-only findings share one test. Q5-123 and Q5-126 have their own branches and tests (review 12-5).
 *
 * @mutate src/content/giftGuidePicks/25-days-sponsors.json | "price":76.5,"priceAt":"2026-12-01","band":100 | "price":76.5,"priceAt":"2026-12-01","band":500
 * @mutate scripts/giftGuidePrices1201.mjs |   return { ...pick, price: p, priceAt: PRICES_AT_1201, ...band }; |   return { ...pick, price: p, priceAt: PRICES_AT_1201 };
 * @mutate src/pages/info/holidays/holidayParts.tsx |       <div className="min-w-0 pt-1"> |       <div className="mt-auto min-w-0 pt-1">
 * @mutate src/pages/info/holidays/holidayParts.tsx |   const linkSep = "\u00a0·\u00a0"; |   const linkSep = "\u00a0· ";
 * @mutate src/lib/guideQa.mjs |   const out = []; |   return items.slice(0, n); const out = [];
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx | Shop Small is over. Approved listings no longer show on the site. | Approved ones show on 25 Days sponsors, Louisiana shops.
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx | `${v.name ?? "The listing"} was approved` | `${v.name ?? "The listing"} is on Shop Small`
 * @mutate src/content/holidayHub/lights.mjs | "format":"drive-through","url":"https://themerriestmile.com/" | "format":"drive-through","url":null
 * @mutate src/components/admin/adminPayoutBatches/HeldForReview.tsx | <div className="space-y-0.5 text-ds-11 text-muted-foreground" data-testid="held-howto"> | <div className="space-y-0.5 text-xs text-muted-foreground" data-testid="held-howto">
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | text-[hsl(var(--amber-ink))] | text-amber-700
 * @mutate src/pages/info/holidays/holidayParts.tsx |   return `${a}, ${c}`; |   return `${regionLabel("acadiana")} · ${a}`;
 * @mutate src/content/holidayHub/events.mjs | "address":"Orpheum, Lafon Center or Fuhrmann Auditorium" | "address":"Orpheum, New Orleans"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";
import { HOLIDAY_EVENT_KIND, HOLIDAY_REGIONS, HOLIDAY_WORDS, holidayMapsQuery, regionLabel } from "@/content/holidayHub/holidayHub.mjs";
import { holidayHubQa } from "@/lib/guideQa.mjs";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HolidayCard, holidayDatesDisplay, placeLine } from "@/pages/info/holidays/holidayParts";
import { pickAt1201 } from "../../../scripts/giftGuidePrices1201.mjs";
import { giftGuides } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { blankComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const code = (p: string) => blankComments(read(p));

describe("Q5-127: gift guides, Holiday Hub, admin sponsors", () => {
  it("FTU-1493: every priced 25 Days sponsors pick sits in the budget band its price belongs to", () => {
    const band = (n: number) => (n <= 25 ? 25 : n <= 50 ? 50 : n <= 100 ? 100 : 500);
    const picks = (JSON.parse(read("src/content/giftGuidePicks/25-days-sponsors.json")) as { picks: Array<{ name: string; price?: number; band?: number }> }).picks;
    const priced = picks.filter((p) => typeof p.price === "number" && p.band !== undefined);
    expect(priced.length).toBeGreaterThan(20);
    for (const p of priced) expect(p.band, p.name).toBe(band(p.price!));
    // The sweep that set the $76.50 sale price moves the band with it, so a rerun can't put it back.
    expect(pickAt1201({ href: "https://crew-dog.com/products/lsu-landscape-embroidered-crewneck", price: 102, band: 500 })).toMatchObject({ price: 76.5, band: 100 });
  });

  it("V-557 V-562 V-563 V-564: cards hug their content, the day row fades at its edge, every undated row has its line, and Website never starts a line alone", () => {
    const parts = code("src/pages/info/holidays/holidayParts.tsx");
    expect(parts).not.toContain("mt-auto min-w-0 pt-1");
    expect(parts).toContain('<div className="min-w-0 pt-1">');
    // Every undated row carries its own border; no divide-y sibling rule that kept only the first desktop row's line.
    expect(parts).toContain('className="flex min-w-0 flex-col gap-0.5 border-b border-border py-3 font-sans"');
    expect(parts).not.toMatch(/divide-y divide-border md:grid/);
    expect(parts).toContain('const linkSep = "\\u00a0·\\u00a0";');
    expect(parts.match(/\? linkSep : null/g)?.length).toBe(2);
    const hub = code("src/pages/info/holidays/HolidayHub.tsx");
    expect(hub).toContain("md:[mask-image:linear-gradient(to_right,#000_calc(100%-48px),transparent)]");
  });

  it("V-558: every card's place line reads \"Venue or street, Town\", with the region only on its own small line", () => {
    expect(placeLine("Heymann Performing Arts Center", "Lafayette")).toBe("Heymann Performing Arts Center, Lafayette");
    expect(placeLine("Historic City Hall front plaza, 1001 Ryan St, Lake Charles", "Lake Charles")).toBe("Historic City Hall front plaza, 1001 Ryan St, Lake Charles");
    expect(placeLine("300 Gravier St", "New Orleans")).toBe("300 Gravier St, New Orleans");
    // No town twice: an address with its own ZIP is whole as it stands.
    expect(placeLine("3601 Thomas Rd, Baton Rouge, LA 70807", "Baker")).toBe("3601 Thomas Rd, Baton Rouge, LA 70807");
    const all = [...HOLIDAY_LIGHTS, ...HOLIDAY_EVENTS];
    expect(all.length).toBeGreaterThan(150);
    for (const i of all) {
      const line = placeLine(i.address, i.city);
      // No "Lafayette · Acadiana · ..." (region first) and no "Baker · Baton Rouge · ..." (town twice).
      expect(line, i.id).not.toContain(" · ");
      // No six-line paragraph of venues in the place line: those go one per date in the note.
      expect(line.length, i.id).toBeLessThan(110);
    }
    const lpo = HOLIDAY_EVENTS.find((e) => e.id === "E070")!;
    // The concert plays three venues on different dates, so the address must not pick one (review of V-558).
    expect(lpo.address).toBe("Orpheum, Lafon Center or Fuhrmann Auditorium");
    expect(placeLine(lpo.address, lpo.city)).toBe("Orpheum, Lafon Center or Fuhrmann Auditorium, New Orleans / Luling / Covington");
    const lpoMaps = holidayMapsQuery(lpo);
    for (const venue of ["Orpheum", "Lafon Center", "Fuhrmann Auditorium"]) expect(lpoMaps).toContain(venue);
    expect(lpoMaps).not.toMatch(/Orpheum, New Orleans/);
    expect(lpo.note).toBe("Dec 3 · Orpheum, New Orleans. Dec 5 · Lafon Center, Luling. Dec 10-11 · Fuhrmann Auditorium, Covington.");
    // A venue-only address (the Heymann Center cards moved to the undated list 12-7, V-556: its site has no page for this year yet).
    const item = HOLIDAY_EVENTS.find((e) => e.address === "Moncus Park")!;
    const c = render(<MemoryRouter><ul><HolidayCard item={item} kind="event" tag="Concert" /></ul></MemoryRouter>).container;
    expect(c.querySelector("[data-holiday-place]")!.textContent).toContain("Moncus Park, Lafayette");
    expect(c.querySelector("[data-holiday-region]")!.textContent).toBe(regionLabel(item.region));
  });

  it("V-559: no unexplained SWLA / NELA / SRAC / NSU / LPO, and Réveillon says what it is", () => {
    const labels = HOLIDAY_REGIONS.map((r) => r.label).join(" ");
    expect(labels).not.toMatch(/\b(SWLA|NELA|GNO)\b/);
    expect(regionLabel("lake-charles")).toBe("Lake Charles & Southwest");
    expect(HOLIDAY_EVENT_KIND.reveillon).toBe("Réveillon (Christmas dinner menu)");
    const names = HOLIDAY_EVENTS.map((e) => e.name);
    expect(names.some((n) => /^SRAC\b|^NSU\b|^LPO\b/.test(n))).toBe(false);
    expect(names).toContain("Louisiana Philharmonic (LPO) Classical Christmas");
    // The guides side menu (also on /holidays) says what "25 Days" is.
    expect(giftGuides.sideSponsorsLabel).toBe("25 Days of Giveaways: sponsors");
    expect(giftGuidesEs.sideSponsorsLabel).toBe("Patrocinadores de 25 Días de sorteos");
  });

  it("V-560: no cut-off \"(new in)\", no start-less range, no past surcharge, one wording for closed days, an Alex Winter Fête row that says which part it is", () => {
    const all = [...HOLIDAY_LIGHTS, ...HOLIDAY_EVENTS];
    for (const i of all) {
      if (i.dates) expect(holidayDatesDisplay(i.dates), i.name).not.toMatch(/\(new in\)|^Nov\b(?!\u00a0\d)|\bnot Dec\b/);
      expect(i.price ?? "", i.name).not.toMatch(/after Nov 26/);
    }
    const fete = all.filter((i) => /Alex Winter Fête/.test(i.name)).map((i) => i.name);
    // One row since the undated procession was dropped with the season over (FTU-0910).
    expect(fete.length).toBe(1);
    expect(fete.every((n) => n !== "Alex Winter Fête")).toBe(true);
    // "See calendar" must point somewhere: every such row carries its website link.
    const dangling = all.filter((i) => /see calendar/i.test(i.hours ?? "") && !i.url).map((i) => i.name);
    expect(dangling).toEqual([]);
    expect(HOLIDAY_LIGHTS.find((l) => l.id === "L019")?.url).toBe("https://themerriestmile.com/");
  });

  it("V-565: the lights answers name places from different regions, not only the first few Lafayette spots", () => {
    const qa = holidayHubQa(HOLIDAY_LIGHTS, HOLIDAY_EVENTS, "2026-12-04");
    const where = qa.find((x) => x.q === "Where can I see Christmas lights in Louisiana?");
    expect(where).toBeTruthy();
    const named = HOLIDAY_LIGHTS.filter((l) => where!.a.includes(l.name));
    expect(named.length).toBeGreaterThan(1);
    expect(new Set(named.map((l) => l.region)).size).toBe(named.length);
  });

  it("V-567: the day's list says the count up top covers the whole season", () => {
    expect(HOLIDAY_WORDS.dayMore).toBe("Showing one day. Pick another day above to see the rest.");
    expect(code("src/pages/info/holidays/HolidayHub.tsx")).toContain('note={days.length > 1 ? <span data-holiday-day-more="">{W.dayMore}</span> : undefined}');
  });

  it("FTU-1669: admin sponsors, Held for review and the Declutter problem cards use the app's confirm and the ds type scale", () => {
    const files = [
      "src/pages/admin/sponsors/AdminSponsorsPage.tsx",
      "src/pages/admin/sponsors/SbsReviewPanel.tsx",
      "src/components/admin/adminPayoutBatches/HeldForReview.tsx",
      "src/components/admin/settings/DeclutterProblemsCard.tsx",
      "src/components/admin/settings/DeclutterProblemCase.tsx",
      "src/components/admin/settings/DeclutterProblemTalk.tsx",
    ];
    for (const f of files) {
      const src = code(f);
      expect(src, f).not.toMatch(/(?<![\w-])text-(xs|sm|base|lg)(?![\w-])/);
      // The black LOCAL PREVIEW banner on the sponsors page keeps its yellow on purpose; the other screens use tone tokens.
      if (!f.includes("/sponsors/")) expect(src, f).not.toMatch(/(?<![\w-])text-(amber|yellow|orange)-\d{3}/);
      expect(src, f).not.toContain("window.confirm");
    }
    expect(code("src/components/admin/settings/DeclutterProblemsCard.tsx")).toContain("text-[hsl(var(--amber-ink))]");
    const page = code("src/pages/admin/sponsors/AdminSponsorsPage.tsx");
    expect(page).toContain('title="Delete this link?"');
    expect(page).toContain('primaryLabel="Delete link" primaryTone="sienna"');
  });

  it("FTU-1494: the Shop Small panel says Shop Small is over, names no page, and hides with nothing waiting", () => {
    const panel = code("src/pages/admin/sponsors/SbsReviewPanel.tsx");
    expect(panel).not.toContain('href="/gift-guides/small-business-saturday"');
    expect(panel).not.toContain("/gift-guides/25-days-sponsors");
    expect(panel).toContain("Shop Small is over. Approved listings no longer show on the site.");
    expect(panel).not.toContain("is on Shop Small");
  });
});
