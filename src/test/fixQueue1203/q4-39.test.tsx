/**
 * Fix queue 12-03, unit Q4-39 (gift guides, 25 Days, Holiday Hub). One test per finding, named with its id.
 *
 * @mutate src/lib/sponsor/dates.ts |     while (liveDay < lastDay && nowMs >= giveawayDayClosesUtc(liveDay)) liveDay++; |     liveDay = Math.min(lastDay, firstDay + Math.floor((nowMs - start) / 86_400_000));
 * @mutate supabase/functions/_shared/giveawayClock.ts | const SPONSOR_DAY_CLOSES_AT_HOUR = 19; | const SPONSOR_DAY_CLOSES_AT_HOUR = 24;
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |       {share && <GiftGuideShare | {<GiftGuideShare
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx |       {giveawayDay && (\n      <GiveawayCard | {(\n      <GiveawayCard
 * @mutate src/pages/info/giftGuides/GiftGuideGiveawayCard.tsx |     while (day < 25 && nowMs >= giveawayDayClosesUtc(day)) day++; |     while (false) day++;
 * @mutate src/pages/info/giftGuides/GiftGuideThemeRow.tsx | <GiftGuideTile key={g.slug} g={g} label={g.title} | <GiftGuideTile key={g.slug} g={g}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-themes-row .gg-name{height:2.6em;overflow:hidden} | .gg-themes-row .gg-name{}
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |  data-gift-theme={isThemeGuide(guide.slug) ? "" : undefined}> | >
 * @mutate src/pages/info/giftGuides/GuideBackToTop.tsx |   return screen > 0 && scrolled > screen * 2; |   return screen > 0 && scrolled > screen * 20;
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       {isThemeGuide(guide.slug) && <LazyGuideBackToTop />} | {null}
 * @mutate src/pages/info/giftGuides/LazyGuideBackToTop.tsx |     const stop = whenPageSettled(() => { |     const stop = ((cb: () => void) => { cb(); return () => {}; })(() => {
 * @mutate scripts/giftGuidePriceAgeRule.mjs |  \|\| oldestAge >= OLDEST_MAX_DAYS \|\| |  \|\|
 * @mutate src/pages/info/holidays/holidayParts.tsx |   const listing = site ? null : openableDocumentUrl(item.source); |   const listing = null as string \| null;
 * @mutate src/content/holidayHub/events.mjs | "url":"https://www.radiancetechnologiesindependencebowl.com/50th-anniversary" | "url":null
 * @mutate src/pages/info/holidays/HolidayHub.tsx | W.shortDay(HOLIDAY_CHECKED_DAY) | W.shortDay(GUIDE_UPDATED.holidays?.day)
 * @mutate src/pages/info/holidays/holidayParts.tsx | const ACTION_PILL = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border | const ACTION_PILL = "inline-flex min-h-11 shrink-0 items-center gap-1.5
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { countdown } from "@/lib/sponsor/dates";
import { sponsorPage as C } from "@/content/sponsorPage";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { giveawayDayLine } from "@/pages/info/giftGuides/GiftGuideLanding";
import { GiftGuideTools } from "@/pages/info/giftGuides/GiftGuideShare";
import { HolidayCard, HolidayUndatedRow } from "@/pages/info/holidays/holidayParts";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_CHECKED_DAY, HOLIDAY_WORDS, isOver } from "@/content/holidayHub/holidayHub.mjs";
import { GiftGuideThemeRow } from "@/pages/info/giftGuides/GiftGuideThemeRow";
import { GuideBackToTop, backToTopShown } from "@/pages/info/giftGuides/GuideBackToTop";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { KIDS_THEME_GUIDES_1124, isThemeGuide } from "@/content/giftGuideLive.mjs";
import { guideBySlug } from "@/content/giftGuideCatalog";
import { priceAgeStatus } from "../../../scripts/giftGuidePriceAgeRule.mjs";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
/** Louisiana time in December (CST, UTC-6) as UTC ms. */
const la = (day: number, hour: number, minute = 0, second = 0) => Date.UTC(2026, 11, day, hour + 6, minute, second);

describe("Q4-39: the 25 Days clock", () => {
  it("FTU-1090, FTU-1471: the live day turns over at 7 PM Louisiana time, and the giveaway is over at 7 PM on Dec 25", () => {
    expect(countdown(la(3, 18, 59)).liveDay).toBe(3);
    expect(countdown(la(3, 19, 0)).liveDay).toBe(4);
    expect(countdown(la(3, 23, 30)).liveDay).toBe(4);
    expect(countdown(la(4, 6)).liveDay).toBe(4);
    // Owner 12-2: Day 2 opened with the 8 PM post on Dec 1.
    expect(countdown(la(1, 0)).liveDay).toBe(1);
    expect(countdown(la(1, 19, 30)).liveDay).toBe(1);
    expect(countdown(la(1, 20, 0)).liveDay).toBe(2);
    expect(countdown(la(25, 18, 59))).toMatchObject({ phase: "live", liveDay: 25 });
    expect(countdown(la(25, 19, 0)).phase).toBe("over");
    expect(countdown(la(24, 21)).liveDay).toBe(25);
  });
});

describe("Q4-39: gift guides", () => {
  it("FTU-1017: My Wish List and a shared list show no header Share (it shared the guides landing, not the list)", () => {
    const draw = (share: boolean) => render(<MemoryRouter><GiftGuideTools path="/gift-guides" title={G.title} many myList share={share} /></MemoryRouter>);
    const on = draw(true);
    expect(on.container.querySelector("[data-gift-share]")).toBeTruthy();
    on.unmount();
    const off = draw(false);
    expect(off.container.querySelector("[data-gift-share]")).toBeNull();
    expect(read("src/pages/info/GiftGuides.tsx")).toContain('<GiftGuideTools path="/gift-guides" title={G.title} many myList={myList} share={!(myList || shared)} />');
  });

  it("FTU-0907: the 25 Days card says it's free, where to enter, the Facebook line, and is gone after Dec 25", () => {
    expect(G.giveaways.body).toMatch(/^Free to enter/);
    expect(G.giveaways.body).toContain("How to enter is on our Facebook post.");
    expect(G.giveaways.cta).toBe("How to enter on Facebook");
    expect(G.giveaways.notFacebook).toBe(C.entrant.notFacebook);
    expect(giftGuidesEs.giveaways!.body).toMatch(/^Gratis para participar/);
    expect(giftGuidesEs.giveaways!.notFacebook).toMatch(/Facebook/);
    for (const s of [G.giveaways.body, G.giveaways.cta, G.giveaways.notFacebook]) expect(s).not.toMatch(/—|!/);
    expect(giveawayDayLine("2026-12-26")).toBeNull();
    // Q4-39 review: with the clock the card's day turns over at 7 PM like /25days, and it's gone after the Dec 25 close.
    expect(giveawayDayLine("2026-12-03", la(3, 18, 59))).toBe(G.giveaways.dayOf(3));
    expect(giveawayDayLine("2026-12-03", la(3, 19, 0))).toBe(G.giveaways.dayOf(4));
    expect(giveawayDayLine("2026-12-03", la(3, 19, 0))).toBe(G.giveaways.dayOf(countdown(la(3, 19, 0)).liveDay!));
    expect(giveawayDayLine("2026-12-01", la(1, 19, 30))).toBe(G.giveaways.dayOf(1));
    expect(giveawayDayLine("2026-11-30", la(1, 0) - 3_600_000)).toBe(G.giveaways.startsTomorrow);
    expect(giveawayDayLine("2026-12-25", la(25, 18, 59))).toBe(G.giveaways.dayOf(25));
    expect(giveawayDayLine("2026-12-25", la(25, 19, 0))).toBeNull();
    // Fix queue 1203 Q3-11: the card itself moved to GiftGuideGiveawayCard.tsx (the sponsors page draws it too).
    const landing = read("src/pages/info/giftGuides/GiftGuideLanding.tsx");
    expect(landing).toMatch(/\{giveawayDay && \(\s*<GiveawayCard day=\{giveawayDay\} \/>/);
    expect(read("src/pages/info/giftGuides/GiftGuideGiveawayCard.tsx")).toContain("{G.giveaways.notFacebook}");
    expect(landing).toContain("giveawayDayLine(today, Date.now())");
  });

  it("FTU-1016: the finder's results mount the Save for someone picker, so their hearts open the same sheet", () => {
    expect(read("src/pages/info/GiftGuides.tsx")).toContain('{(guide || deals?.kind === "deals" || sidePage === "finder") && <LazySaveForSomeone />}');
  });

  it("FTU-1016: the Swipe done grid has no heart that could write to My Wish List (Q4-50 review FTU-1501: Saved for + Remove)", () => {
    // The grid's hearts used to save a planner gift to My Wish List until the picker loaded. FTU-1501 took the heart off
    // the grid (each card says who it is saved for, with Remove), so no tap there reaches My Wish List at all.
    const sw = read("src/pages/info/giftGuides/fun/SwipeGifts.tsx");
    expect(sw).toContain("? <SwipeSavedGrid saved={saved} forName={forName} santa={santa}");
    const grid = read("src/pages/info/giftGuides/fun/SwipeSavedGrid.tsx");
    expect(grid).toContain('data-swipe-saved-grid=""');
    expect(grid).not.toMatch(/Heart|PickRow|togglePick|addToWishList|heartTap/);
    for (const f of [sw, grid]) expect(f).not.toMatch(/^import [^;]*from "\.\.\/SaveForSomeone"/m);
  });
});

describe("Q4-39: Holiday Hub", () => {
  it("V-555: Website and Add to calendar are outlined pill buttons with icons; the undated row's link reads Directions like Website", () => {
    const dated = HOLIDAY_EVENTS.find((e) => e.url && e.start && !e.tba);
    expect(dated).toBeTruthy();
    const { container, unmount } = render(<MemoryRouter><ul><HolidayCard item={dated!} kind="event" /></ul></MemoryRouter>);
    const site = container.querySelector("[data-holiday-site]")!;
    const ics = container.querySelector("[data-holiday-ics]")!;
    for (const el of [site, ics]) {
      expect(el.className).toMatch(/\brounded-full\b/);
      expect(el.className).toMatch(/\bborder\b/);
      expect(el.className).toMatch(/\bmin-h-11\b/);
      expect(el.querySelector("svg")).toBeTruthy();
    }
    unmount();
    const undated = [...HOLIDAY_LIGHTS, ...HOLIDAY_EVENTS].find((i) => !i.start && i.address);
    expect(undated).toBeTruthy();
    const row = render(<MemoryRouter><ul><HolidayUndatedRow item={undated!} kind="light" /></ul></MemoryRouter>);
    const maps = row.container.querySelector("[data-holiday-maps]")!;
    expect(maps.textContent).toMatch(/^Directions/);
    expect(maps.className).toMatch(/font-semibold/);
  });

  it("V-556: who checked the list and when sits at the top; the undated note is not only about house lights", () => {
    expect(HOLIDAY_WORDS.checkedTop).toBe("Checked by Louisiana Helpr on {date}. Times can change, so check with the organizer before you go.");
    // Some cards carry an "Event listing" link and many undated rows have no link, so the top line can't say "tap Website".
    expect(HOLIDAY_WORDS.checkedTop).not.toMatch(/Website/);
    const hub = read("src/pages/info/holidays/HolidayHub.tsx");
    const top = hub.indexOf("data-holiday-checked");
    expect(top).toBeGreaterThan(0);
    // Under the day chips (the chips stay the filters row's next sibling, owner 11-22), above the list itself.
    expect(top).toBeGreaterThan(hub.indexOf("data-holiday-days="));
    expect(top).toBeLessThan(hub.indexOf("{searching ? ("));
    // Review 12-7: the date is the day a person checked the links, not the content hash's day (it moves on any edit).
    expect(hub).toContain("W.checkedTop.replace(\"{date}\", W.shortDay(HOLIDAY_CHECKED_DAY))");
    expect(hub).not.toContain("GUIDE_UPDATED");
    expect(HOLIDAY_CHECKED_DAY).toMatch(/^2026-12-\d{2}$/);
    expect(HOLIDAY_WORDS.undatedNote).toMatch(/^We don't have 2026 dates for these yet\./);
    expect(HOLIDAY_WORDS.checkFirst).not.toContain("Dates TBA");
  });

  it("V-556: every dated card still to come on the check day links to the organizer's page or a published listing", () => {
    const all = [...HOLIDAY_EVENTS, ...HOLIDAY_LIGHTS];
    // A card that ended before the check day is hidden for good (isOver), so no visitor can reach it again.
    const shown = all.filter((i) => i.start && !isOver(i, HOLIDAY_CHECKED_DAY));
    expect(shown.length).toBeGreaterThan(50);
    const missing = shown.filter((i) => !i.url && !i.source).map((i) => i.id);
    expect(missing).toEqual([]);
    for (const i of shown) for (const link of [i.url, i.source]) if (link) expect(link, i.id).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//);
    const url = (id: string) => all.find((i) => i.id === id)?.url;
    expect(url("E003")).toBe("https://www.shopacadianamall.com/event/santa-photos-at-acadiana-mall");
    expect(url("E132")).toMatch(/^https:\/\/www\.shrevearts\.org\/events-2-1\/2026\/11\/21\/happy-holidays-wrap-it-up/);
    expect(url("E167")).toBe("https://www.nsula.edu/press-room/campus-events-and-activities-for-nov-29-dec-5/");
    expect(url("E138")).toBe("https://www.radiancetechnologiesindependencebowl.com/50th-anniversary");
    // FTU-0910 (2026-12-21): the season was over for the events with no page for this year, so they were dropped, never given a guessed
    // date. Land of Lights stays undated, and so do the Christmas Eve bonfires (E095).
    const dropped = ["E007", "E012", "E018", "E021", "E022", "E023", "E035", "E037", "E048", "E049", "E050", "E051", "E058", "E103", "E104", "E135", "E136", "E156", "E157", "E158"];
    expect(all.filter((x) => dropped.includes(x.id))).toEqual([]);
    expect(HOLIDAY_EVENTS.filter((e) => !e.start).map((e) => e.id)).toEqual(["E095"]);
    const unconfirmed = ["E095", "L077"];
    for (const id of unconfirmed) {
      const i = all.find((x) => x.id === id);
      expect(i, id).toBeTruthy();
      expect([i!.tba, i!.dates, i!.start, i!.end, i!.hours, i!.days ?? null], id).toEqual([true, null, null, null, null, null]);
    }
  });

  it("V-556: a card with only a published listing shows an Event listing pill, never a Website one", () => {
    const listed = HOLIDAY_EVENTS.find((e) => e.id === "E087")!;
    expect(listed.url).toBeNull();
    expect(listed.source).toBe("https://www.audacy.com/magic1019/latest/2026-holiday-events-guide");
    const a = render(<MemoryRouter><ul><HolidayCard item={listed} kind="event" /></ul></MemoryRouter>);
    const pill = a.container.querySelector("[data-holiday-source]")!;
    expect(pill.getAttribute("href")).toBe(listed.source);
    expect(pill.textContent).toMatch(/^Event listing/);
    expect(pill.className).toMatch(/\brounded-full\b/);
    expect(a.container.querySelector("[data-holiday-site]")).toBeNull();
    a.unmount();
    // With an organizer page the card shows Website only.
    const both = { ...HOLIDAY_EVENTS.find((e) => e.id === "E138")!, source: listed.source };
    const b = render(<MemoryRouter><ul><HolidayCard item={both} kind="event" /></ul></MemoryRouter>);
    expect(b.container.querySelector("[data-holiday-site]")).toBeTruthy();
    expect(b.container.querySelector("[data-holiday-source]")).toBeNull();
    b.unmount();
  });
});

describe("Q4-39: gift guides, open on Dec 5", () => {
  it("V-490: the Kids theme covers show each guide's name as 14px text under the cover, under a 'Shop by favorite character' heading", () => {
    expect(G.themeRowHead).toBe("Shop by favorite character");
    expect(giftGuidesEs.themeRowHead).toBe("Compre por su personaje favorito");
    const { container } = render(<MemoryRouter><GiftGuideThemeRow /></MemoryRouter>);
    const row = container.querySelector("[data-gift-theme-row]")!;
    expect(row.querySelector("h2")?.textContent).toBe(G.themeRowHead);
    const tiles = [...row.querySelectorAll("a[data-gift-tile]")];
    expect(tiles).toHaveLength(KIDS_THEME_GUIDES_1124.length);
    tiles.forEach((a, i) => {
      const name = a.querySelector("[data-gift-tile-name]")!;
      expect(name.textContent).toBe(guideBySlug(KIDS_THEME_GUIDES_1124[i])!.title);
      // Visible, not the screen-reader-only kind.
      expect(name.className).toBe("gg-name");
    });
    // 14px, and a fixed two-line height so the row and its stand-in keep one height (no jump when the chunk loads).
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-name\{display:block;font-size:14px;/);
    expect(GIFT_GUIDES_CSS).toContain(".gg-themes-row .gg-name{height:2.6em;overflow:hidden}");
    const page = read("src/pages/info/GiftGuides.tsx");
    expect(page).toContain('<p className="gg-themes-head invisible">{G.themeRowHead}</p>');
    expect(page).toContain('<li><span className="gg-cover" /><span className="gg-name" /></li>');
  });

  it("V-493: a themed guide (Bluey's ~300 gifts) shows 4 across on a wide screen, like the deals page; Her, Him and Kids keep 3", () => {
    expect(isThemeGuide("bluey")).toBe(true);
    expect(isThemeGuide("her")).toBe(false);
    expect(read("src/pages/info/giftGuides/GiftGuideView.tsx")).toContain('data-gift-guide={guide.slug} data-gift-theme={isThemeGuide(guide.slug) ? "" : undefined}>');
    expect(GIFT_GUIDES_CSS).toContain("@media (min-width:1280px){[data-gift-theme] .gg-list:not(.gg-top10){grid-template-columns:repeat(4,minmax(0,1fr))}}");
  });

  it("V-493: a themed guide shows Back to top after about two screens of scroll, and it takes the reader back up", async () => {
    // Loaded after the page draws, and only on the themed guides (Bluey, Cars ...), not Her, Him or Kids.
    const view = read("src/pages/info/giftGuides/GiftGuideView.tsx");
    expect(view).toContain("{isThemeGuide(guide.slug) && <LazyGuideBackToTop />}");
    expect(view).not.toMatch(/import [^;]*from "\.\/GuideBackToTop"/);
    const lazy = read("src/pages/info/giftGuides/LazyGuideBackToTop.tsx");
    expect(lazy).toContain('import("./GuideBackToTop")');
    // Off the first load: it waits for the page to settle, like the Save for someone picker.
    expect(lazy).toMatch(/whenPageSettled\(\(\) => \{\s*void loadBackToTop\(\)/);
    expect(G.backToTop).toBe("Back to top");
    expect(giftGuidesEs.backToTop).toBe("Volver arriba");
    expect(backToTopShown(1600, 800)).toBe(false);
    expect(backToTopShown(1601, 800)).toBe(true);
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const { unmount } = render(<GuideBackToTop />);
    expect(screen.queryByRole("button", { name: "Back to top" })).toBeNull();
    act(() => {
      Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 1700 });
      document.dispatchEvent(new Event("scroll"));
    });
    const btn = screen.getByRole("button", { name: "Back to top" });
    // 44px tall, portaled to the body (a fixed button inside the page is not the screen's).
    expect(btn.className).toContain("min-h-11");
    expect(btn.parentElement).toBe(document.body);
    fireEvent.click(btn);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    act(() => {
      Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 100 });
      document.dispatchEvent(new Event("scroll"));
    });
    expect(screen.queryByRole("button", { name: "Back to top" })).toBeNull();
    unmount();
    scrollTo.mockRestore();
    Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
  });

  it("FTU-0909 (warning part): the price sweep fails once a guide's OLDEST check is 25 days old, even with a fresh newest check", () => {
    // Checks made on 2026-11-21 hide on 2026-12-21; the sweep warns from 2026-12-16.
    expect(priceAgeStatus(["2026-11-21", "2026-12-15"], 0, "2026-12-15").bad).toBe(false);
    expect(priceAgeStatus(["2026-11-21", "2026-12-16"], 0, "2026-12-16").bad).toBe(true);
    expect(priceAgeStatus(["2026-11-22", "2026-12-16"], 0, "2026-12-16").bad).toBe(false);
    // The older rules still hold: a stale newest check, or a pick with no price.
    expect(priceAgeStatus(["2026-12-10", "2026-12-14"], 0, "2026-12-16").bad).toBe(true);
    expect(priceAgeStatus(["2026-12-16"], 1, "2026-12-16").bad).toBe(true);
    expect(read("scripts/gift-guide-price-age.mjs")).toContain('import { priceAgeStatus } from "./giftGuidePriceAgeRule.mjs";');
  });
});
