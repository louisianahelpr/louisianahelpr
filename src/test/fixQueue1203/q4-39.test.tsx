/**
 * Fix queue 12-03, unit Q4-39 + Q4-110 (gift guides, 25 Days, Holiday Hub). One test per finding, named with its id.
 *
 * @mutate src/lib/sponsor/dates.ts |     while (liveDay < lastDay && nowMs >= giveawayDayClosesUtc(liveDay)) liveDay++; |     liveDay = Math.min(lastDay, firstDay + Math.floor((nowMs - start) / 86_400_000));
 * @mutate supabase/functions/_shared/sponsorSignup.ts | export const SPONSOR_DAY_CLOSES_AT_HOUR = 19; | export const SPONSOR_DAY_CLOSES_AT_HOUR = 24;
 * @mutate supabase/functions/_shared/email-templates/sponsorDelivery.ts |  Please ship within a week. Before your day, reply with a photo of the prize so we can show it in the post.' } | ' }
 * @mutate src/pages/sponsor/SponsorPage.tsx |   if (entrant && backend && (stateQ.isPending \|\| on)) { |   if (entrant && backend && on) {
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |       {share && <GiftGuideShare | {<GiftGuideShare
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx |       {giveawayDay && (\n      <aside | {(\n      <aside
 * @mutate supabase/functions/sponsor-25days/index.ts | return json({ error: 'day_closed', closed_days: closed }, 409) | return json({ error: 'full', full_days: closed }, 409)
 * @mutate src/components/sponsor/ClaimSection.tsx |     const id = setInterval(() => setTick((t) => t + 1), 60_000); |     const id = 0;
 * @mutate src/components/sponsor/ClaimSection.tsx |   return (days.length > 1 ? E.closedMany : E.closed) |   return (false ? E.closedMany : E.closed)
 * @mutate src/components/sponsor/ClaimSection.tsx | {soonPickedDays(form.days, nowMs).length > 0 ? | {false ?
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx |     while (day < 25 && nowMs >= giveawayDayClosesUtc(day)) day++; |     while (false) day++;
 * @mutate src/pages/info/giftGuides/GiftGuideThemeRow.tsx | <GiftGuideTile key={g.slug} g={g} label={g.title} | <GiftGuideTile key={g.slug} g={g}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-themes-row .gg-name{height:2.6em;overflow:hidden} | .gg-themes-row .gg-name{}
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |  data-gift-theme={isThemeGuide(guide.slug) ? "" : undefined}> | >
 * @mutate scripts/giftGuidePriceAgeRule.mjs |  || oldestAge >= OLDEST_MAX_DAYS || |  ||
 * @mutate src/pages/info/holidays/holidayParts.tsx | const ACTION_PILL = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border | const ACTION_PILL = "inline-flex min-h-11 shrink-0 items-center gap-1.5
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { countdown } from "@/lib/sponsor/dates";
import { closedGiveawayDays, giveawaysOver } from "../../../supabase/functions/_shared/sponsorSignup";
import { sponsorDeliveryLine } from "../../../supabase/functions/_shared/email-templates/sponsorDelivery";
import { sponsorPage as C } from "@/content/sponsorPage";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { giveawayDayLine } from "@/pages/info/giftGuides/GiftGuideLanding";
import { GiftGuideTools } from "@/pages/info/giftGuides/GiftGuideShare";
import { HolidayCard, HolidayUndatedRow } from "@/pages/info/holidays/holidayParts";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_WORDS } from "@/content/holidayHub/holidayHub.mjs";
import type { SponsorBackend } from "@/lib/sponsor/api";
import type { SponsorPublicState } from "@/lib/sponsor/types";
import { ClaimSection, closedMessage, soonPickedDays } from "@/components/sponsor/ClaimSection";
import { GiftGuideThemeRow } from "@/pages/info/giftGuides/GiftGuideThemeRow";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { KIDS_THEME_GUIDES_1124, isThemeGuide } from "@/content/giftGuideLive.mjs";
import { guideBySlug } from "@/content/giftGuideCatalog";
import { priceAgeStatus } from "../../../scripts/giftGuidePriceAgeRule.mjs";

// The /25days on/off check never answers in these tests (pending for good), unless a test says otherwise.
const stateGate = vi.hoisted(() => ({ resolve: null as null | ((v: unknown) => void) }));
vi.mock("@/lib/sponsor/api", async (orig) => {
  const real = await orig<typeof import("@/lib/sponsor/api")>();
  const backend: SponsorBackend = {
    publicState: () => new Promise((r) => { stateGate.resolve = r as (v: unknown) => void; }) as ReturnType<SponsorBackend["publicState"]>,
    logVisit: async () => undefined,
    submit: async () => { throw new Error("no submit in this test"); },
    logoUrl: () => "",
    founderPhotoUrl: () => "",
    entryUrl: async () => null,
  };
  return { ...real, sponsorBackend: async () => backend };
});

import SponsorPage from "@/pages/sponsor/SponsorPage";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
/** Louisiana time in December (CST, UTC-6) as UTC ms. */
const la = (day: number, hour: number, minute = 0, second = 0) => Date.UTC(2026, 11, day, hour + 6, minute, second);
const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };
const tile = (d: number) => screen.getByRole("button", { name: new RegExp(`^December ${d},`) }) as HTMLButtonElement;

describe("Q4-110 / Q4-39: the 25 Days clock", () => {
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

  it("FTU-1094, FTU-1474: a day can't be picked once its post is up (7 PM the day before), and the page re-reads the clock", () => {
    expect(closedGiveawayDays([4], la(3, 18, 59))).toEqual([]);
    expect(closedGiveawayDays([4], la(3, 19, 0))).toEqual([4]);
    expect(closedGiveawayDays([2], la(1, 19, 59))).toEqual([]);
    expect(closedGiveawayDays([2], la(1, 20, 0))).toEqual([2]);
    expect(closedGiveawayDays([1], la(1, 0))).toEqual([1]);
    expect(giveawaysOver(la(24, 18, 59))).toBe(false);
    expect(giveawaysOver(la(24, 19, 0))).toBe(true);
    // The calendar no longer freezes the closed days at its first render (a page left open past 7 PM).
    const claim = read("src/components/sponsor/ClaimSection.tsx");
    expect(claim).not.toMatch(/useMemo\(\(\) => new Set\(closedGiveawayDays/);
    expect(claim).toContain("const closedDays = new Set([...closedGiveawayDays(DAYS, nowMs), ...extraClosed]);");
  });

  it("FTU-1474: a day whose post went up is answered as closed, and the page says it's no longer open, not 'just filled up'", () => {
    const fn = blankComments(read("supabase/functions/sponsor-25days/index.ts"));
    const check = fn.indexOf("closedGiveawayDays(s.days, Date.now())");
    expect(check).toBeGreaterThan(0);
    expect(fn.slice(check, check + 300)).toContain("error: 'day_closed', closed_days: closed");
    expect(fn.slice(check, check + 300)).not.toContain("error: 'full'");
    expect(blankComments(read("src/lib/sponsor/api.ts"))).toMatch(/body\?\.error === "day_closed" && Array\.isArray\(body\.closed_days\)\) return \{ ok: false, kind: "closed", closedDays:/);
    const claim = blankComments(read("src/components/sponsor/ClaimSection.tsx"));
    const branch = claim.indexOf('res.kind === "closed"');
    expect(branch).toBeGreaterThan(0);
    expect(claim.slice(branch, branch + 500)).toContain("setBanner(closedMessage(res.closedDays));");
    expect(C.claim.errors.closed).toBe("Sorry, {days} is no longer open. That day's post is already up. Pick another day?");
    expect(C.claim.errors.closed).not.toMatch(/filled up|\u2014/);
  });

  it("FTU-1474: the closed banner reads right for one day and for two or more", () => {
    expect(closedMessage([4])).toBe("Sorry, December 4 is no longer open. That day's post is already up. Pick another day?");
    expect(closedMessage([4, 3])).toBe("Sorry, December 3 and 4 are no longer open. Their posts are already up. Pick another day?");
    expect(closedMessage([3, 4, 5])).not.toMatch(/ is no longer|That day's/);
    expect(C.claim.errors.closedMany).not.toMatch(/\u2014/);
  });

  it("FTU-1474: the sign-up ask no longer says any day still to come is open, and points at the any-day box", () => {
    expect(C.claim.deadline).toBe("Late sponsors are always welcome. Pick a day still open, or tick 'Any day is fine' and we'll fit you in.");
    expect(C.claim.deadline).not.toContain("any day still to come");
    expect(C.claim.deadline).toContain(`'${C.claim.anyDay}'`);
  });

  it("FTU-1474: a page left open past 7 PM redraws tomorrow's tile as Done within a minute, with no other render", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(la(3, 18, 59, 30));
    onTestFinished(() => { vi.useRealTimers(); });
    render(<ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />);
    expect(tile(4).disabled).toBe(false);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(tile(4).disabled).toBe(true);
    expect(tile(4).getAttribute("aria-label")).toBe(`December 4, ${C.claim.done}`);
    expect(tile(5).disabled).toBe(false);
  });

  it("FTU-1094: a picked day in the next 3 days shows the gift card or pickup advice under the calendar; later days don't", () => {
    // Dec 4, 10 AM in Louisiana: Dec 5, 6 and 7 are the next 3 days.
    const now = la(4, 10);
    expect(soonPickedDays([5, 6, 7, 8, 20], now)).toEqual([5, 6, 7]);
    expect(soonPickedDays([8], la(4, 23, 59))).toEqual([]);
    expect(soonPickedDays([1, 2], Date.UTC(2026, 10, 28, 16))).toEqual([1]); // Nov 28, 10 AM: Dec 1 is 3 days out, Dec 2 is 4
    expect(C.claim.soonHint).toBe("Picking a day in the next 3 days? A digital gift card or local pickup works best.");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    onTestFinished(() => { vi.useRealTimers(); });
    render(<ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />);
    expect(screen.queryByTestId("claim-soon-hint")).toBeNull();
    fireEvent.click(tile(12));
    expect(screen.queryByTestId("claim-soon-hint")).toBeNull();
    fireEvent.click(tile(6));
    expect(screen.getByTestId("claim-soon-hint").textContent).toBe(C.claim.soonHint);
    fireEvent.click(tile(6));
    expect(screen.queryByTestId("claim-soon-hint")).toBeNull();
  });
});

describe("Q4-110: the sponsor confirmation email", () => {
  it("FTU-1096, FTU-1480: the day is shown as asked for, not final; no 48-hour promise; the post is that day's shared post", () => {
    const email = read("supabase/functions/_shared/email-templates/sponsor-25days.tsx");
    const confirm = email.slice(email.indexOf("export const SponsorConfirmationEmail"), email.indexOf("export const SponsorAdminEmail"));
    expect(confirm.length).toBeGreaterThan(500);
    expect(confirm).not.toContain('label="Your day(s)"');
    expect(confirm).toContain('label="Day(s) you asked for"');
    expect(confirm).not.toContain("You're in for the 25 Days");
    expect(confirm).toContain("We got your 25 Days sign-up: ${s.daysLabel}. We'll confirm your day.");
    expect(confirm).not.toContain("within 48 hours");
    expect(confirm).toContain("Lexi will email you to confirm your day and the prize details.");
    expect(confirm).not.toContain("your post");
    expect(confirm).toContain("write and publish that day's post");
    expect(confirm).toContain("run the entries and pick the winners.");
  });

  it("FTU-1097: each delivery line asks what the form asked (ship within a week, a photo, pickup address and hours, the card before the day)", () => {
    const admin = "admin@louisianahelpr.com";
    const winner = sponsorDeliveryLine("winner", admin).line;
    expect(winner).toContain("within 24 hours of picking the winner");
    expect(winner).toContain("shipping address");
    expect(winner).toContain("Please ship within a week.");
    expect(winner).toContain("reply with a photo of the prize");
    expect(sponsorDeliveryLine("pickup", admin).line).toContain("Reply with your pickup address and hours");
    expect(sponsorDeliveryLine("digital", admin).line).toContain("Please send it before your day.");
    for (const d of ["helpr", "winner", "digital", "pickup"] as const) expect(sponsorDeliveryLine(d, admin).line).not.toMatch(/—/);
  });
});

function at(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/25days" element={<SponsorPage />} />
          <Route path="/sponsor" element={<SponsorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q4-110: /25days and /sponsor", () => {
  it("FTU-1479, FTU-1116: /25days draws its hero and lineup while the on/off check is still out, with no spinner", async () => {
    const { container } = at("/25days");
    await waitFor(() => expect(screen.getByText(C.entrant.headlineLead)).toBeTruthy());
    expect(container.querySelector("[data-sponsor-pending]")).toBeTruthy();
    expect(container.querySelectorAll('[data-testid="lineup-partner"]').length).toBeGreaterThan(5);
    expect(container.querySelector(".lh25-spinner")).toBeNull();
    expect(container.querySelector("form")).toBeNull();
  });

  it("FTU-1100: on /sponsor the lineup comes after the sign-up, so the brand pitch and form are not pushed down", () => {
    const page = read("src/pages/sponsor/SponsorPage.tsx");
    const brand = page.slice(page.indexOf("<HeadSponsor />"));
    expect(brand.length).toBeGreaterThan(200);
    const claim = brand.indexOf("<ClaimSection ");
    const lineup = brand.indexOf("<Lineup />");
    expect(claim).toBeGreaterThan(0);
    expect(lineup).toBeGreaterThan(claim);
    expect(brand.indexOf("<BrandGets />")).toBeLessThan(claim);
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
    expect(giftGuidesEs.giveaways.body).toMatch(/^Gratis para participar/);
    expect(giftGuidesEs.giveaways.notFacebook).toMatch(/Facebook/);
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
    const landing = read("src/pages/info/giftGuides/GiftGuideLanding.tsx");
    expect(landing).toMatch(/\{giveawayDay && \(\s*<aside className="gg-helpr" aria-label=\{G\.giveaways\.title\}/);
    expect(landing).toContain("{G.giveaways.notFacebook}");
    expect(landing).toContain("giveawayDayLine(today, Date.now())");
  });

  it("FTU-1016: the finder's results mount the Save for someone picker, so their hearts open the same sheet", () => {
    expect(read("src/pages/info/GiftGuides.tsx")).toContain('{(guide || deals?.kind === "deals" || sidePage === "finder") && <LazySaveForSomeone />}');
  });

  it("FTU-1016: the Swipe done grid mounts the Save for someone picker (its own chunk), so its hearts open the same sheet", () => {
    const sw = read("src/pages/info/giftGuides/fun/SwipeGifts.tsx");
    const grid = sw.indexOf("data-swipe-saved-grid");
    expect(grid).toBeGreaterThan(0);
    expect(sw.slice(grid - 200, grid)).toContain("<SwipeSaveFor />");
    expect(sw).toContain('import { SwipeSaveFor } from "./SwipeSaveFor";');
    const lazy = read("src/pages/info/giftGuides/fun/SwipeSaveFor.tsx");
    expect(lazy).toContain('const loadSaveFor = () => loadModule(() => import("../SaveForSomeone"));');
    for (const f of [sw, lazy]) expect(f).not.toMatch(/^import [^;]*from "\.\.\/SaveForSomeone"/m);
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
    // Some cards have no Website link (A Cajun Night Before Christmas, SRAC...), so the top line can't point at one.
    expect([...HOLIDAY_EVENTS, ...HOLIDAY_LIGHTS].some((i) => !i.url)).toBe(true);
    expect(HOLIDAY_WORDS.checkedTop).not.toMatch(/Website/);
    const hub = read("src/pages/info/holidays/HolidayHub.tsx");
    const top = hub.indexOf("data-holiday-checked");
    expect(top).toBeGreaterThan(0);
    // Under the day chips (the chips stay the filters row's next sibling, owner 11-22), above the list itself.
    expect(top).toBeGreaterThan(hub.indexOf("data-holiday-days="));
    expect(top).toBeLessThan(hub.indexOf("{searching ? ("));
    expect(HOLIDAY_WORDS.undatedNote).toMatch(/^We don't have 2026 dates for these yet\./);
    expect(HOLIDAY_WORDS.checkFirst).not.toContain("Dates TBA");
  });

  it("V-556: the named cards with no link now carry the organizer page checked on Dec 5", () => {
    const url = (id: string) => HOLIDAY_EVENTS.find((i) => i.id === id)?.url;
    expect(url("E003")).toBe("https://www.shopacadianamall.com/event/santa-photos-at-acadiana-mall");
    expect(url("E132")).toMatch(/^https:\/\/www\.shrevearts\.org\/events-2-1\/2026\/11\/21\/happy-holidays-wrap-it-up/);
    expect(url("E167")).toBe("https://www.nsula.edu/press-room/campus-events-and-activities-for-nov-29-dec-5/");
    // E012 (A Cajun Night Before Christmas) has no organizer page we could find; it and the other dated cards
    // with no link are tracked in docs/OPEN.md under V-556 until each has a checked link.
    const open = readFileSync(resolve(__dirname, "../../..", "docs/OPEN.md"), "utf8");
    const item = open.slice(open.indexOf("**V-556 "));
    expect(item.startsWith("**V-556 ")).toBe(true);
    const missing = [...HOLIDAY_EVENTS, ...HOLIDAY_LIGHTS].filter((i) => i.start && !i.url).map((i) => i.id);
    expect(missing).toContain("E012");
    for (const id of missing) expect(item.split("done-when:")[0], id).toContain(id);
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

  it("V-493 (length part): a themed guide (Bluey's ~300 gifts) shows 4 across on a wide screen, like the deals page; Her, Him and Kids keep 3", () => {
    expect(isThemeGuide("bluey")).toBe(true);
    expect(isThemeGuide("her")).toBe(false);
    expect(read("src/pages/info/giftGuides/GiftGuideView.tsx")).toContain('data-gift-guide={guide.slug} data-gift-theme={isThemeGuide(guide.slug) ? "" : undefined}>');
    expect(GIFT_GUIDES_CSS).toContain("@media (min-width:1280px){[data-gift-theme] .gg-list:not(.gg-top10){grid-template-columns:repeat(4,minmax(0,1fr))}}");
  });

  it("FTU-0909 (warning part): the price sweep fails once a guide's OLDEST check is 25 days old, even with a fresh newest check", () => {
    // Nov 21 checks hide on Dec 21; the sweep warns from Dec 16.
    expect(priceAgeStatus(["2026-11-21", "2026-12-15"], 0, "2026-12-15").bad).toBe(false);
    expect(priceAgeStatus(["2026-11-21", "2026-12-16"], 0, "2026-12-16").bad).toBe(true);
    expect(priceAgeStatus(["2026-11-22", "2026-12-16"], 0, "2026-12-16").bad).toBe(false);
    // The older rules still hold: a stale newest check, or a pick with no price.
    expect(priceAgeStatus(["2026-12-10", "2026-12-14"], 0, "2026-12-16").bad).toBe(true);
    expect(priceAgeStatus(["2026-12-16"], 1, "2026-12-16").bad).toBe(true);
    expect(read("scripts/gift-guide-price-age.mjs")).toContain('import { priceAgeStatus } from "./giftGuidePriceAgeRule.mjs";');
  });
});
