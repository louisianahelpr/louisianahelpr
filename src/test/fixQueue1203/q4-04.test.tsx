/**
 * Fix queue 2026-12-03, Q4-04 (the giveaway pages /25days and /sponsor). One test per finding, named with its id.
 *
 * @mutate src/components/sponsor/Sections.tsx |         <p className="lh25-eyebrow lh25-eyebrow-entrant">{E.eyebrow}</p> |         <p className="lh25-eyebrow lh25-eyebrow-entrant">{C.hero.eyebrow}</p>
 * @mutate src/pages/sponsor/SponsorPage.tsx |             <Lineup shopLink /> |             <Lineup />
 * @mutate src/components/sponsor/Sections.tsx |         <Link to={C.links.giftGuides}>{C.footer.giftGuidesLink}</Link>\n |         {null}\n
 * @mutate supabase/functions/_shared/sponsorSignup.ts |   return closedGiveawayDays(ALL_GIVEAWAY_DAYS, nowMs).length === ALL_GIVEAWAY_DAYS.length; |   return false;
 * @mutate src/components/sponsor/ClaimSection.tsx |         <h2 id="lh25-claim">{over ? C.claim.nextYear.title : C.claim.title}</h2> |         <h2 id="lh25-claim">{C.claim.title}</h2>
 * @mutate supabase/functions/sponsor-25days/index.ts |   if (nextYear) s.notes = withNextYearNote(s.notes) |   if (false) s.notes = withNextYearNote(s.notes)
 * @mutate src/components/sponsor/Sections.tsx |         <p className="lh25-free" data-testid="sponsor-free">{C.hero.free}</p> |         {null}
 * @mutate src/pages/sponsor/sponsor.css | .lh25-lineup-day.lh25-lineup-later { display: none; } | @media (max-width: 639.98px) { .lh25-lineup-day.lh25-lineup-later { display: none; } }
 * @mutate src/pages/sponsor/sponsor.css | a.lh25-lineup-brand::after { content: "↗" / ""; | a.lh25-lineup-brand::before { content: "";
 * @mutate src/components/giftGuidesPromoGate.ts |   return todayIso(joined) >= GIVEAWAY_FIRST_DAY && !giveawayPromoClosedBefore(); |   return !giveawayPromoClosedBefore();
 * @mutate src/components/giftGuidesPromoGate.ts |   if (native \|\| !joinedAt) return false; |   if (!joinedAt) return false;
 * @mutate src/pages/home/HomeDashboard.tsx | <GiftGuidesPromo where="home" kind="giveaway" /> | <GiftGuidesPromo where="home" />
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ClaimSection } from "@/components/sponsor/ClaimSection";
import { About, BrandGets, EntrantHero, Footer, Hero, Lineup, PreviewCard, publicPartners, TrustStrip, WhatWeAsk } from "@/components/sponsor/Sections";
import { sponsorPage as C } from "@/content/sponsorPage";
import type { SponsorPublicState, SponsorSignupPayload } from "@/lib/sponsor/types";
import { NEXT_YEAR_NOTE, giveawaysOver, withNextYearNote } from "../../../supabase/functions/_shared/sponsorSignup";
import { blankComments } from "../helpers/blankNonCode";
import GiftGuidesPromo from "@/components/GiftGuidesPromo";
import { GIVEAWAY_PROMO_KEY, giveawayStripShows } from "@/components/giftGuidesPromoGate";

const ROOT = path.resolve(__dirname, "../../..");
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
const CSS = blankComments(read("src/pages/sponsor/sponsor.css"));
const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };

function at(nowMs: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(nowMs);
  onTestFinished(() => { vi.useRealTimers(); });
}

freezeSponsorSeason();

describe("Q4-04: /25days", () => {
  it("FTU-1089: the /25days hero says it is hosted by Louisiana Helpr", () => {
    render(<MemoryRouter><EntrantHero enterUrl="https://www.facebook.com/x" /></MemoryRouter>);
    expect(document.querySelector(".lh25-eyebrow")?.textContent).toBe("December 1–25 · Hosted by Louisiana Helpr");
  });

  it("FTU-1091: /25days links the sponsors' gift guide under the lineup intro, and the footer links the guides", () => {
    render(<MemoryRouter><Lineup shopLink /><Footer /></MemoryRouter>);
    const shop = screen.getByTestId("lineup-shop-guide");
    expect(shop.getAttribute("href")).toBe("/gift-guides/25-days-sponsors");
    expect(shop.textContent).toBe("Shop gifts from our sponsors →");
    const footerLinks = [...document.querySelectorAll(".lh25-footer a")].map((a) => a.getAttribute("href"));
    expect(footerLinks).toContain("/gift-guides");
    // Only /25days asks for it.
    const page = blankComments(read("src/pages/sponsor/SponsorPage.tsx"));
    expect(page.match(/<Lineup shopLink \/>/g)?.length).toBe(1);
    expect(page.indexOf("<Lineup shopLink />")).toBeLessThan(page.indexOf("<Hero "));
  });

  it("FTU-1482, V-584, V-585: the lineup intro thanks the sponsors, doesn't call them all Louisiana businesses, and only promises linked names", () => {
    expect(C.lineup.intro).toBe("Thank you to every business and brand giving gifts to Louisiana families this December. We're so grateful. Tap a name with ↗ to visit their page.");
    expect(C.lineup.intro).not.toMatch(/Louisiana businesses/);
  });

  it("V-570: the live day is a plain status line, not a box that looks like a button", () => {
    expect(C.hero.countdownLive).toBe("Live now · Day {day} of 25");
    const rule = /\.lh25-countdown-live \{([^}]*)\}/.exec(CSS)?.[1] ?? "";
    expect(rule).toContain("font:");
    expect(rule).not.toMatch(/border|padding/);
  });

  it("V-572, V-582: every width opens with 12 sponsors and a Show all button; the count is in the heading", () => {
    render(<MemoryRouter><Lineup /></MemoryRouter>);
    const n = publicPartners().length;
    expect(n).toBeGreaterThan(100);
    expect(document.getElementById("lh25-lineup")?.textContent).toBe(`${n} sponsors this year`);
    expect(screen.getAllByTestId("lineup-partner").filter((c) => c.classList.contains("lh25-lineup-later")).length).toBe(n - 12);
    expect(screen.getByRole("button", { name: `Show all ${n} sponsors` })).toBeTruthy();
    // Hidden at every width, not only under 640px; the button row is never hidden by a width query.
    expect(CSS).toMatch(/(^|\n)\.lh25-lineup-day\.lh25-lineup-later \{ display: none; \}/);
    expect(CSS).not.toMatch(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*?\s*\.lh25-lineup-day\.lh25-lineup-later \{ display: none; \}/);
    expect(CSS).not.toMatch(/\.lh25-lineup-more-row \{ display: none; \}/);
  });

  it("V-571, V-585: every sponsor name has the same box and colour; a linked one adds a small ↗; cards in a row are the same height", () => {
    expect(CSS).toMatch(/\n\.lh25-lineup-brand \{[^}]*display: inline-flex;[^}]*min-height: 44px;/);
    expect(CSS).toMatch(/a\.lh25-lineup-brand \{ color: var\(--ink\); text-decoration: none; \}/);
    expect(CSS).toMatch(/a\.lh25-lineup-brand::after \{ content: "↗" \/ "";/);
    expect(CSS).toMatch(/\.lh25-lineup \{[^}]*align-items: stretch;/);
    render(<MemoryRouter><Lineup /></MemoryRouter>);
    const cards = screen.getAllByTestId("lineup-partner");
    const linked = cards.filter((c) => c.querySelector("a.lh25-lineup-brand")).length;
    const plain = cards.filter((c) => c.querySelector("span.lh25-lineup-brand")).length;
    expect(linked).toBeGreaterThan(50);
    expect(plain).toBeGreaterThan(0);
  });
});

describe("Q4-04: /sponsor", () => {
  it("FTU-1099: the hero shows the real sponsor count, and the unbacked 'not bots' claim is gone", () => {
    render(<MemoryRouter><Hero greetingBrand={null} /><TrustStrip /></MemoryRouter>);
    expect(screen.getByTestId("sponsor-partner-count").textContent).toBe(`${publicPartners().length} businesses and brands are giving away prizes this December.`);
    expect(document.body.textContent).not.toMatch(/not bots/);
  });

  it("V-583: the cost is said under the hero buttons and first in What we ask", () => {
    render(<MemoryRouter><Hero greetingBrand={null} /><WhatWeAsk /></MemoryRouter>);
    expect(screen.getByTestId("sponsor-free").textContent).toBe("Free for businesses. You just donate the prize.");
    expect(C.whatWeAsk.body.startsWith("There's no fee. ")).toBe(true);
  });

  it("FTU-1473: no promise that each brand's prize gets its own winner or that days have 2-3 brands", () => {
    const words = JSON.stringify(C);
    expect(words).not.toMatch(/its own winner|two or three brands/);
    expect(C.howItWorks.steps[0].body).toBe("Choose any day still to come (or several!). Several brands share each day, and every brand is featured and tagged in that day's post.");
    expect(C.faq.items.find((i) => i.q === "Can more than one brand be on the same day?")?.a).toBe("Yes. Most days feature several brands, and every brand is featured and tagged in that day's post. We'll let you know who won your prize.");
  });

  it("FTU-1476, FTU-1109: the sample caption has no y'all, no 'our Facebook post', and thanks the sponsor", () => {
    render(<MemoryRouter><PreviewCard /></MemoryRouter>);
    const cap = document.querySelector(".lh25-preview-caption")?.textContent ?? "";
    expect(cap).toBe("🎁 GIVEAWAY TIME! Today's giveaway features YOUR BRAND HERE, a Louisiana favorite. Thank you so much for making today possible! Good luck to everyone entering ⚜️");
    expect(cap).not.toMatch(/y'all|Facebook post/);
  });

  it("FTU-1478: the Facebook group is named and promised only once its link is real", () => {
    expect(C.links.facebookGroup).toMatch(/^\[/); // still a placeholder today
    render(<MemoryRouter><About /><BrandGets /></MemoryRouter>);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/Facebook group|our group/i);
    expect(text).toContain("Your brand tagged and linked on our Facebook page and our website.");
    // The with-group wording is kept for when the owner fills the link.
    expect(C.about.bodyWithGroup).toContain("Community Facebook group");
    expect(blankComments(read("src/components/sponsor/Sections.tsx"))).toMatch(/\{group \? C\.about\.bodyWithGroup : C\.about\.body\}/);
  });

  it("FTU-1093: after Dec 25 the sign-up asks for next December, with no calendar, any-day box or late-sponsor line", async () => {
    // FTU-1094: Dec 25 closes when its post goes up, 7:00 PM on Dec 24 in Louisiana (01:00 UTC Dec 25).
    expect(giveawaysOver(Date.UTC(2026, 11, 25, 0, 59))).toBe(false);
    expect(giveawaysOver(Date.UTC(2026, 11, 25, 1, 0))).toBe(true);
    expect(withNextYearNote(null)).toBe(NEXT_YEAR_NOTE);
    expect(withNextYearNote("Ring the bell")).toBe(`${NEXT_YEAR_NOTE}\nRing the bell`);
    expect(withNextYearNote(withNextYearNote("x"))).toBe(`${NEXT_YEAR_NOTE}\nx`);

    at(Date.UTC(2026, 11, 26, 18));
    const sent: SponsorSignupPayload[] = [];
    render(
      <MemoryRouter>
        <Hero greetingBrand={null} />
        <ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async (p) => { sent.push(p); return { ok: true, days: [], anyDay: true }; }} />
      </MemoryRouter>,
    );
    expect(document.getElementById("lh25-claim")?.textContent).toBe("Want in next December?");
    expect(document.body.textContent).toContain("Tell us about your brand and prize and we'll save you a spot.");
    expect(document.getElementById("lh25-days")).toBeNull();
    expect(screen.queryByText(C.claim.anyDay)).toBeNull();
    expect(document.body.textContent).not.toMatch(/Late sponsors/);

    fireEvent.change(document.getElementById("lh25-brand")!, { target: { value: "Bayou Candle Co" } });
    fireEvent.change(document.getElementById("lh25-contact")!, { target: { value: "Ann" } });
    fireEvent.change(document.getElementById("lh25-email")!, { target: { value: "ann@example.com" } });
    fireEvent.change(document.getElementById("lh25-prize")!, { target: { value: "A candle set" } });
    fireEvent.click(document.getElementById("lh25-agree")!);
    fireEvent.submit(document.querySelector("form.lh25-form")!);
    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0].anyDay).toBe(true);
    expect(sent[0].days).toEqual([]);
    await waitFor(() => expect(screen.getByTestId("sponsor-thanks").textContent).toContain("We'll reach out before next December's giveaways."));
    expect(screen.getByTestId("sponsor-thanks").textContent).not.toMatch(/You're in|confirm your day/);

    // The server saves it with the next-year note and sends the next-year thank-you.
    const fn = blankComments(read("supabase/functions/sponsor-25days/index.ts"));
    const over = fn.indexOf("const nextYear = giveawaysOver(Date.now())");
    expect(over).toBeGreaterThan(0);
    expect(over).toBeLessThan(fn.indexOf("sponsor_create_signup"));
    expect(fn).toMatch(/if \(nextYear\) s\.notes = withNextYearNote\(s\.notes\)/);
    expect(fn).toMatch(/ref: s\.ref, nextYear,/);
    const tpl = read("supabase/functions/_shared/email-templates/sponsor-25days.tsx");
    const conf = tpl.slice(tpl.indexOf("export const SponsorConfirmationEmail"), tpl.indexOf("export const SponsorAdminEmail"));
    expect(conf).toMatch(/s\.nextYear \? 'Thanks!' : "You're in! 🎉"/);
    expect(conf).toContain("We'll reach out before next December's giveaways");
  });

  it("FTU-1093: before Dec 25 the calendar and late-sponsor line still show", () => {
    at(Date.UTC(2026, 11, 10, 18));
    render(<MemoryRouter><Hero greetingBrand={null} /><ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} /></MemoryRouter>);
    expect(document.getElementById("lh25-claim")?.textContent).toBe(C.claim.title);
    expect(document.getElementById("lh25-days")).not.toBeNull();
    expect(document.body.textContent).toContain(C.hero.deadline);
  });
});

describe("Q4-04: Home", () => {
  const dec3 = new Date(2026, 11, 3, 10);
  it("FTU-0083: a member who joined in December sees the 25 Days strip on the website, Dec 1 to 25 only", () => {
    window.localStorage.removeItem(GIVEAWAY_PROMO_KEY);
    const joinedDec2 = new Date(2026, 11, 2, 9).toISOString();
    expect(giveawayStripShows(joinedDec2, false, dec3)).toBe(true);
    // Joined before December: not one of the giveaway's new members.
    expect(giveawayStripShows(new Date(2026, 10, 20).toISOString(), false, dec3)).toBe(false);
    // The iOS app waits for the owner's OK (Apple 5.3.2).
    expect(giveawayStripShows(joinedDec2, true, dec3)).toBe(false);
    // After Dec 25 nothing.
    expect(giveawayStripShows(joinedDec2, false, new Date(2026, 11, 26, 10))).toBe(false);
    expect(giveawayStripShows(null, false, dec3)).toBe(false);
  });

  it("FTU-0083: the strip says 25 Days, opens /25days in the gift strip's slot, and stays closed once closed", () => {
    window.localStorage.removeItem(GIVEAWAY_PROMO_KEY);
    const { container, unmount } = render(<MemoryRouter><GiftGuidesPromo where="home" kind="giveaway" now={dec3} /></MemoryRouter>);
    const strip = container.querySelector('[data-gift-promo-strip="giveaway"]')!;
    expect(strip).not.toBeNull();
    expect(strip.className).toContain("h-14 sm:h-12");
    expect(strip.textContent).toContain("25 Days of Louisiana Giveaways");
    expect(strip.textContent).toContain("See today's giveaway");
    expect(container.querySelector("[data-gift-promo-link]")?.getAttribute("href")).toBe("/25days");
    fireEvent.click(container.querySelector("[data-gift-promo-close]")!);
    expect(container.querySelector("[data-gift-promo]")).toBeNull();
    expect(window.localStorage.getItem(GIVEAWAY_PROMO_KEY)).toBe("1");
    expect(giveawayStripShows(new Date(2026, 11, 2).toISOString(), false, dec3)).toBe(false);
    unmount();
    window.localStorage.removeItem(GIVEAWAY_PROMO_KEY);
    // Home draws it before the gift guides strip, lazily, with its slot held.
    const home = blankComments(read("src/pages/home/HomeDashboard.tsx"));
    const g = home.indexOf('<GiftGuidesPromo where="home" kind="giveaway" />');
    expect(g).toBeGreaterThan(0);
    expect(g).toBeLessThan(home.indexOf('<GiftGuidesPromo where="home" giveawayLink='));
    expect(home).toContain("giveawayStripShows(user?.created_at, isNativePlatform)");
  });

  it("FTU-0083: the strip's words are in English and Spanish", () => {
    expect(read("src/lib/i18n/enYourPage.ts")).toContain('"yp.giveawayStrip": "25 Days of Louisiana Giveaways"');
    expect(read("src/lib/i18n/esYourPage.ts")).toContain('"yp.giveawayStrip": "25 días de regalos en Luisiana"');
    expect(read("src/lib/i18n/esYourPage.ts")).toContain('"yp.giveawayStripLine": "Mira el regalo de hoy"');
  });
});
