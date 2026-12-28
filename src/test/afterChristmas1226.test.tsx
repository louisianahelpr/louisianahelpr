/**
 * After Christmas (audit 12-25: NEW-01, NEW-02, NEW-03, NEW-09, NEW-13, SEO-03, SEO-04, SEO-10). The giveaway ended at
 * 7 PM on December 25; every place that invites people to enter it, on the page and in the text Google reads, must stop
 * at that moment by date, and the Christmas pages must say something true in January with no new deploy.
 *
 * @mutate src/components/giftGuidesPromoGate.ts | return !native && todayIso(now) >= GIVEAWAY_FIRST_DAY && !giveawayOver(now.getTime()); | return !native && todayIso(now) >= GIVEAWAY_FIRST_DAY && !giftPromoOver(now);
 * @mutate src/components/sponsor/Sections.tsx | const words = over ? C.hero.nextYear : C.hero; | const words = C.hero;
 * @mutate src/content/holidayHub/holidayHub.mjs | if (item.tba) return today > | if (item.tba) return today < "2000" &&
 * @mutate api/share.ts | const page = { ...own, ...seasonPageMetaFor(`/${id}`, { hubOver: hubSeasonOver(today), helpSeason: holidayHelpSeason(today), guidesOver: guideSeasonOver() }) }; | const page = own;
 * @mutate src/pages/info/holidays/HolidayHub.tsx | {over ? <HolidaySeasonOver /> : <HolidayHubList />} | <HolidayHubList />
 * @mutate api/share.ts | withGuideShell(page, hubShellOn(shells.pages[slug], louisianaToday(new Date())), shells.css) | withGuideShell(page, shells.pages[slug], shells.css)
 * @mutate src/content/holidayHub/holidayHub.mjs |   if (md >= "12-26" \|\| md < "02-01") return "after"; |   if (md >= "12-26" \|\| md < "12-01") return "after";
 * @mutate src/content/holidayHub/holidayHub.mjs |   return md >= "11-01" ? "before" : "any"; |   return "before";
 * @mutate src/pages/info/holidays/HolidayHire.tsx | ...seasonPageMetaFor("/holidays/hire-a-helpr", { helpSeason: season }) | ...{}
 * @mutate src/content/lastMinuteSeason.mjs |   return !(month === 12 && day >= 15 && day <= 25); |   return month < 11 \|\| (month === 12 && day > 25);
 * @mutate src/content/guideSearchPages.mjs | (page.over && lastMinuteOver() ? { ...page, ...page.over } : page) | page
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import HolidayHub from "@/pages/info/holidays/HolidayHub";
import HolidayHire from "@/pages/info/holidays/HolidayHire";
import { MemoryRouter } from "react-router-dom";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";
import { buildSeoData } from "@/prerender/seoData";
import { GIVEAWAY_OVER_UTC, giveawayOver } from "@/lib/giveawayOver.mjs";
import { giveawayDayClosesUtc } from "../../supabase/functions/_shared/giveawayClock";
import { giveawayLandingShows, giveawayLinkShows, giveawayStripShows } from "@/components/giftGuidesPromoGate";
import { FinalCta, Hero, HowItWorks, Lineup } from "@/components/sponsor/Sections";
import { publicPartners } from "@/lib/sponsor/lineup";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";
import { HOLIDAY_HUB_LAST_DAY, filterHolidayItems, holidayHelpOn, hubSeasonOver, runsBetween } from "@/content/holidayHub/holidayHub.mjs";
import { HUB_SHELL_KEY, trimHubMarkup } from "@/lib/guideShell.mjs";
import { HUB_GREET_AFTER, renderHubPage } from "@/prerender/guideShells";
import { INFO_BODY_PATHS, type SeoData } from "@/lib/seoBodies.mjs";
import { SEARCH_PAGES, searchPageBySlug, searchPagesOf } from "@/content/guideSearchPages.mjs";
import { lastMinuteOver } from "@/content/lastMinuteSeason.mjs";
import { lastMinuteOn } from "@/content/giftGuideShipping";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";

// The build renders the hub on the server with this same shim (scripts/prerender-static-pages.mjs): the page's stores have
// no server snapshot. A browser render ignores the third argument, so every other test here is unchanged.
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  const useSyncExternalStore: typeof real.useSyncExternalStore = (sub, get) => real.useSyncExternalStore(sub, get, get);
  return { ...real, useSyncExternalStore };
});

const ORIGIN = "https://www.louisianahelpr.com";
const BEFORE = "2026-12-26T00:59:00Z"; // 6:59 PM on Dec 25 in Louisiana
const AFTER = "2026-12-26T01:00:00Z"; // 7:00 PM
const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
};
const day = (iso: string) => at(`${iso}T18:00:00Z`);

let handler: { fetch: (req: Request) => Promise<Response> };
let data: SeoData;
beforeAll(async () => {
  ensureOgShellSnapshot(resolve(__dirname, "../.."));
  data = await buildSeoData();
  vi.doMock(resolve(__dirname, "../../scripts/generated/seo-data.js"), () => ({ SEO_DATA: data }));
  vi.stubGlobal("fetch", async () => new Response("[]", { status: 200 })); // /declutter's photo read
  handler = (await import(/* @vite-ignore */ ["..", "..", "api", "share"].join("/"))).default;
}, 120_000);
afterEach(() => {
  vi.useRealTimers();
});
const served = async (id: string, og = "page") => (await handler.fetch(new Request(`${ORIGIN}/api/share?_og=${og}&_id=${id}`))).text();
/** The parts a reader without JavaScript or a link preview sees: the head's words and our own body. */
const words = (html: string) => [html.match(/<title>[^<]*/)?.[0], ...(html.match(/<meta [^>]*(?:description|og:title|twitter:title|og:image)[^>]*>/g) ?? []), html.match(/<main id="seo-page"[\s\S]*?<\/main>/)?.[0]].join("\n");

describe("the giveaway stops at 7 PM on December 25", () => {
  it("one end time everywhere", () => {
    expect(GIVEAWAY_OVER_UTC).toBe(giveawayDayClosesUtc(25));
    expect([giveawayOver(GIVEAWAY_OVER_UTC - 1), giveawayOver(GIVEAWAY_OVER_UTC)]).toEqual([false, true]);
    // The promo gate writes the time itself (Home's first load), so its last minute is checked here too.
    expect([giveawayLinkShows(false, new Date(GIVEAWAY_OVER_UTC - 1)), giveawayLinkShows(false, new Date(GIVEAWAY_OVER_UTC))]).toEqual([true, false]);
  });

  it("Home's strips and the header link stop with it, not at midnight", () => {
    for (const [iso, on] of [[BEFORE, true], [AFTER, false], ["2027-01-10T18:00:00Z", false]] as const) {
      const now = new Date(iso);
      expect([giveawayLandingShows(now), giveawayLinkShows(false, now), giveawayStripShows("2026-12-05T18:00:00Z", false, now)], iso).toEqual([on, on, on]);
    }
  });

  it("the page for businesses asks for next December and still thanks this year's sponsors", () => {
    const text = () => render(<MemoryRouter><Hero greetingBrand={null} /><HowItWorks /><Lineup /><FinalCta /></MemoryRouter>).container.textContent ?? "";
    const running = /this December|still to come|Here to enter|sponsors this year/;
    at("2026-12-10T18:00:00Z");
    expect(text()).toMatch(running);
    at(AFTER);
    const over = text();
    expect(over).not.toMatch(running);
    expect(over).toContain(`Thank you to the ${publicPartners().length} businesses and brands that gave prizes in 2026.`);
    expect(over).toContain("Want in next December?");
  });

  it("the text Google and link previews read says it is over", async () => {
    at(BEFORE);
    expect(words(await served("25days"))).toContain("Free to enter");
    at(AFTER);
    const html = await served("25days");
    expect(words(html)).not.toMatch(/Free to enter|free to enter|How to enter|give away gifts|og-25days-enter/);
    expect(words(html)).toContain("The 2026 giveaways are over. Thank you to every sponsor");
    expect(words(html)).toContain("og-25days-thanks.png");
    expect(html).not.toContain('"@type":"Event"');
    expect(words(await served("sponsor", "noindex"))).not.toContain("this December");
  });

  it("Help no longer tells anyone how to enter", () => {
    const answers = FAQ_SECTIONS.flatMap((s) => s.items.map((f) => f.a)).filter((a) => typeof a === "string" && /25 Days/.test(a));
    expect(answers.length).toBeGreaterThan(0);
    for (const a of answers) expect(a).not.toMatch(/how to enter/i);
  });
});

describe("SEO-04: no served page shows an unfilled {word}", () => {
  it("every public page's body", async () => {
    const ids = [...INFO_BODY_PATHS.map((p) => p.slice(1)), "holidays", "holidays/hire-a-helpr", "gift-guides", "gift-guides/her", "gift-guides/25-days-sponsors", ...SEARCH_PAGES.map((p) => `gift-guides/${p.slug}`)];
    expect(ids.length).toBeGreaterThan(30);
    for (const when of ["2026-12-10T18:00:00Z", AFTER]) {
      at(when);
      for (const id of ids) expect(words(await served(id)).match(/\{[a-z]+\}/gi), `${id} ${when}`).toBeNull();
    }
  }, 60_000);
});

describe("NEW-02: a day the listing itself leaves out is not listed", () => {
  const all = [...HOLIDAY_LIGHTS, ...HOLIDAY_EVENTS];
  const gappy = all.filter((i) => !i.tba && i.start !== (i.end ?? i.start) && (/closed|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days|\([A-Z][a-z]{2}-[A-Z][a-z]{2}\b|\b\d+(?:-\d+)?(?:, | and )(?:[A-Z][a-z]{2} )?\d+/.test((i.dates ?? "").replace(/; (?!closed).*/, "").replace(/, 20\d\d/g, "")) || /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)-(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) .*(?:Sat|Sun)/.test(i.hours ?? "")));

  it("every listing whose dates have gaps names its days", () => {
    expect(gappy.length).toBeGreaterThan(12);
    expect(gappy.filter((i) => !i.days?.length).map((i) => `${i.id} ${i.dates}`)).toEqual([]);
  });

  it("the days a listing says it is closed are closed", () => {
    let checked = 0;
    for (const i of all) {
      const m = /closed ((?:[A-Z][a-z]{2} )?[\d, -]+)/.exec(i.dates ?? "");
      if (!m) continue;
      for (const part of m[1].replace(/^[A-Z][a-z]{2} /, "").split(",").map((x) => x.trim()).filter(Boolean)) {
        const [a, b = a] = part.split("-").map(Number);
        for (let d = a; d <= b; d++) {
          const iso = `2026-12-${String(d).padStart(2, "0")}`;
          expect(runsBetween(i, iso, iso), `${i.name} ${iso}`).toBe(false);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(8);
    const oaks = HOLIDAY_LIGHTS.find((l) => l.id === "L043")!;
    expect([runsBetween(oaks, "2026-12-30", "2026-12-30"), runsBetween(oaks, "2026-12-31", "2026-12-31"), runsBetween(oaks, "2027-01-01", "2027-01-01")]).toEqual([true, false, true]);
  });
});

describe("NEW-09: January says something true", () => {
  it("nothing is left on the hub after its last day, and the served page says goodbye", async () => {
    const left = (today: string) => filterHolidayItems(HOLIDAY_LIGHTS, HOLIDAY_EVENTS, {}, today);
    expect(left("2026-12-31").length).toBeGreaterThan(50);
    expect(left("2027-01-01").filter((i) => i.tba)).toEqual([]);
    expect(left("2026-12-26").map((i) => i.id)).not.toContain("E095"); // Christmas Eve bonfires, no 2026 date
    expect(left(HOLIDAY_HUB_LAST_DAY).length).toBeGreaterThan(0);
    expect(left("2027-01-07")).toEqual([]);
    expect([hubSeasonOver(HOLIDAY_HUB_LAST_DAY), hubSeasonOver("2027-01-07")]).toEqual([false, true]);
    day("2027-01-08");
    const html = words(await served("holidays"));
    expect(html).toContain("See you next Christmas");
    expect(html).toContain('href="/declutter"');
    expect(html).not.toContain("in one list by date");
  });

  it("the page itself says goodbye, with no filters over an empty list", () => {
    const wrap = (el: ReactElement) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/holidays"]}>{el}</MemoryRouter></QueryClientProvider>).container;
    day("2027-01-06");
    const last = wrap(<HolidayHub />);
    expect(last.querySelector("[data-holiday-season-over]")).toBeNull();
    expect(last.querySelector("[data-holiday-filters]")).not.toBeNull();
    day("2027-01-08");
    const c = wrap(<HolidayHub />);
    expect(c.querySelector("[data-holiday-season-over]")?.textContent).toContain("See you next Christmas");
    expect(c.querySelector("[data-holiday-filters]")).toBeNull();
    const help = wrap(<HolidayHire />);
    expect(help.textContent).toContain("Take down the lights");
    expect(help.textContent).not.toContain("The holidays are busy");
  });

  it("holiday help turns to the after-Christmas jobs", async () => {
    expect(holidayHelpOn("2026-12-25")[0].title).toBe("Hang Christmas lights");
    expect(holidayHelpOn("2026-12-26").map((h) => h.title)).toEqual(["Take down the lights", "Put the decorations away", "Haul it away", "Holiday cleaning", "Party setup and cleanup"]);
    day("2026-12-26");
    expect(words(await served("holidays/hire-a-helpr"))).toContain("Need a hand after the holidays?");
  });
});

describe("NEW-09: the gift guides hub's first screen", () => {
  it("the greeting drawn at build time ends by date too, with no new deploy", async () => {
    // Built in December, exactly as scripts/prerender-static-pages.mjs does it.
    day("2026-12-26");
    const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${await renderHubPage()}</body></html>`, "text/html");
    const hub = trimHubMarkup(doc, HUB_GREET_AFTER);
    expect(hub?.html).toContain("gg-greet-h");
    data.guideShells = { css: ".x{}", pages: { [HUB_SHELL_KEY]: hub! } };
    const greeting = async () => [...(await served("gift-guides")).matchAll(/<p class="gg-greet-[hp]">([^<]*)<\/p>/g)].map((m) => m[1]);
    expect((await greeting())[0]).toMatch(/^Happy holidays/);
    at("2027-01-01T05:59:00Z"); // 11:59 PM on Dec 31 in Louisiana
    expect((await greeting())[0]).toMatch(/^Happy holidays/);
    const after = ["Good gifts, any day", "Birthdays, thank-yous and just because"];
    at("2027-01-01T06:00:00Z"); // midnight
    expect(await greeting()).toEqual(after);
    day("2027-01-02");
    expect(await greeting()).toEqual(after);
    expect(await served("gift-guides")).not.toContain("Happy holidays");
    // The app's own page says the same words that day, so nothing changes once it loads.
    const app = new DOMParser().parseFromString(await renderHubPage(), "text/html");
    expect([...app.querySelectorAll(".gg-greet-h, .gg-greet-p")].map((p) => p.textContent)).toEqual(after);
  }, 60_000);
});

describe("SEO-10: the last-minute gifts page", () => {
  it("says last-minute from December 15 to 25 only, the days its card shows, whatever the year", async () => {
    for (const [iso, over] of [["2026-12-14", true], ["2026-12-15", false], ["2026-12-25", false], ["2026-12-26", true], ["2027-01-15", true], ["2027-11-01", true], ["2027-12-14", true], ["2027-12-16", false], ["2027-12-26", true]] as const) {
      const now = new Date(`${iso}T18:00:00Z`);
      expect(lastMinuteOver(now), iso).toBe(over);
      expect(lastMinuteOn(now), iso).toBe(!over);
    }
    day("2026-12-20");
    expect(searchPageBySlug("last-minute-christmas-gifts")?.intro).toContain("can still make it");
    expect(searchPagesOf("her").map((p) => p.slug)).toContain("last-minute-christmas-gifts");
    day("2026-12-26");
    expect(searchPagesOf("her").map((p) => p.slug)).not.toContain("last-minute-christmas-gifts");
    const html = words(await served("gift-guides/last-minute-christmas-gifts"));
    expect(html).toContain("Quick gifts for any day");
    expect(html).not.toMatch(/still make it|Last-minute|cutoffs/);
  });
});

/** Final review 12-26: both pages went wrong next November, and the help page's head said "hang Christmas lights" all year. */
describe("the holiday pages say what is true on the day, this year and next", () => {
  const HELP = {
    before: { says: ["Hang Christmas lights", "hang the lights", "Holiday help in Louisiana: lights, decorating and cleaning"], jobs: 7 },
    after: { says: ["Take down the lights", "Need a hand after the holidays?", "Christmas light takedown and cleanup in Louisiana"], jobs: 5 },
    any: { says: ["Party setup and cleanup", "Company coming", "Holiday and party help in Louisiana"], jobs: 5 },
  };
  const DAYS = [
    ["2026-12-26", "after", false], ["2027-01-10", "after", false], ["2027-01-31", "after", false], ["2027-02-01", "any", false], ["2027-10-31", "any", false],
    ["2027-11-10", "before", false], ["2026-12-16", "before", true], ["2027-12-16", "before", true], ["2027-12-26", "after", false],
  ] as const;

  it.each(DAYS)("%s: holiday help is the %s version, served and on the page, words and head", async (iso, season) => {
    day(iso);
    const html = words(await served("holidays/hire-a-helpr"));
    const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/holidays/hire-a-helpr"]}><HolidayHire /></MemoryRouter></QueryClientProvider>);
    for (const said of HELP[season].says) expect(html, said).toContain(said);
    expect(container.querySelectorAll("[data-holiday-help]").length).toBe(HELP[season].jobs);
    expect(container.textContent).toContain(HELP[season].says[0]);
    for (const other of Object.keys(HELP).filter((k) => k !== season) as (keyof typeof HELP)[]) {
      for (const wrong of HELP[other].says.filter((w) => w !== "Party setup and cleanup")) {
        expect(html, wrong).not.toContain(wrong);
        expect(container.textContent, wrong).not.toContain(wrong);
      }
    }
    if (season !== "before") expect(`${html} ${container.textContent}`).not.toMatch(/hang (?:the|christmas) lights|lights hung|holidays are busy/i);
    if (season === "any") expect(`${html} ${container.querySelector("[data-holiday-page] section")?.textContent}`).not.toMatch(/tree after Christmas|take down/i);
    // The app keeps the head the server sent.
    expect(html).toContain(`<title>${document.title}`);
    expect(html).toContain(`content="${document.querySelector('meta[name="description"]')?.getAttribute("content")}"`);
  });

  it("the words for the rest of the year are in Spanish too", () => {
    for (const key of ["introAny", "any0Body"]) {
      const [en, es] = [enPublic, esPublic].map((d) => (d as Record<string, string>)[`pub.hol.${key}`]);
      expect(en, key).toBeTruthy();
      expect(es, key).toBeTruthy();
      expect(es, key).not.toBe(en);
    }
  });

  it.each(DAYS)("%s: the quick gifts page (help: %s) says last-minute: %s", async (iso, _season, lastMinute) => {
    day(iso);
    const html = words(await served("gift-guides/last-minute-christmas-gifts"));
    expect(html).toContain(lastMinute ? "<title>Last-minute Christmas gifts in Louisiana |" : "Quick gifts for any day");
    expect(html.match(/<title>[^<]*/)?.[0]).not.toMatch(/20\d\d/);
    if (!lastMinute) expect(html).not.toMatch(/last-minute christmas gifts in|cutoffs|still make it|Christmas is over/i);
  });
});
