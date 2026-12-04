/**
 * Fix queue 2026-12-03, Q5-127 + Q5-123 + Q5-126 (gift guides, 25 Days, Holiday Hub, the sponsor page). One test per
 * finding, named with its id; copy-only and style-only findings share one test.
 *
 * @mutate src/content/giftGuidePicks/25-days-sponsors.json | "price":76.5,"priceAt":"2026-12-01","band":100 | "price":76.5,"priceAt":"2026-12-01","band":500
 * @mutate scripts/giftGuidePrices1201.mjs |   return { ...pick, price: p, priceAt: PRICES_AT_1201, ...band }; |   return { ...pick, price: p, priceAt: PRICES_AT_1201 };
 * @mutate src/pages/info/holidays/holidayParts.tsx |       <div className="min-w-0 pt-1"> |       <div className="mt-auto min-w-0 pt-1">
 * @mutate src/pages/info/holidays/holidayParts.tsx |   const linkSep = "\u00a0·\u00a0"; |   const linkSep = "\u00a0· ";
 * @mutate src/lib/guideQa.mjs |   const out = []; |   return items.slice(0, n); const out = [];
 * @mutate src/components/sponsor/Sections.tsx |       const prize = withAlcoholNote(GENERIC_PRIZE.test(short) ? clean : short); |       const prize = withAlcoholNote(short);
 * @mutate src/components/sponsor/Sections.tsx | prizes: withoutShorterCopies([...prizes]) | prizes: [...prizes]
 * @mutate src/components/sponsor/Sections.tsx |   if (countdown(Date.now()).phase === "over") { |   if (false) {
 * @mutate src/components/sponsor/Sections.tsx |   if (done) return null; |   void done;
 * @mutate src/components/sponsor/Sections.tsx |   if (parts.length === 1) return <Txt text={text} />; |   return <Txt text={text} />;
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx |   const compact = q.isSuccess && pending.length === 0 && !showDone; |   const compact = false;
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx |   if (q.isPending \|\| (q.isSuccess && rows.length === 0)) return null; |   if (q.isPending \|\| (q.isSuccess && pending.length === 0)) return null;
 * @mutate src/content/holidayHub/lights.mjs | "format":"drive-through","url":"https://themerriestmile.com/" | "format":"drive-through","url":null
 * @mutate src/components/admin/adminPayoutBatches/HeldForReview.tsx | <h3 className="text-ds-13 font-semibold">Held for review</h3> | <h3 className="text-sm font-semibold">Held for review</h3>
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | text-[hsl(var(--amber-ink))] | text-amber-700
 */
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sponsorPage } from "@/content/sponsorPage";
import { About, EntrantHero, Faq, FinalCta, Footer, publicPartners } from "@/components/sponsor/Sections";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";
import { HOLIDAY_EVENT_KIND, HOLIDAY_REGIONS, HOLIDAY_WORDS, regionLabel } from "@/content/holidayHub/holidayHub.mjs";
import { holidayHubQa } from "@/lib/guideQa.mjs";
import { holidayDatesDisplay } from "@/pages/info/holidays/holidayParts";
import { pickAt1201 } from "../../../scripts/giftGuidePrices1201.mjs";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { blankComments, blankCssComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const code = (p: string) => blankComments(read(p));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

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

  it("V-559: no unexplained SWLA / NELA / SRAC / NSU / LPO, and Réveillon says what it is", () => {
    const labels = HOLIDAY_REGIONS.map((r) => r.label).join(" ");
    expect(labels).not.toMatch(/\b(SWLA|NELA|GNO)\b/);
    expect(regionLabel("lake-charles")).toBe("Lake Charles & Southwest");
    expect(HOLIDAY_EVENT_KIND.reveillon).toBe("Réveillon (Christmas dinner menu)");
    const names = HOLIDAY_EVENTS.map((e) => e.name);
    expect(names.some((n) => /^SRAC\b|^NSU\b|^LPO\b/.test(n))).toBe(false);
    expect(names).toContain("Louisiana Philharmonic (LPO) Classical Christmas");
  });

  it("V-560: no cut-off \"(new in)\", no start-less range, no past surcharge, one wording for closed days, two clearly different Alex Winter Fête rows", () => {
    const all = [...HOLIDAY_LIGHTS, ...HOLIDAY_EVENTS];
    for (const i of all) {
      if (i.dates) expect(holidayDatesDisplay(i.dates), i.name).not.toMatch(/\(new in\)|^Nov\b(?!\u00a0\d)|\bnot Dec\b/);
      expect(i.price ?? "", i.name).not.toMatch(/after Nov 26/);
    }
    const fete = all.filter((i) => /Alex Winter Fête/.test(i.name)).map((i) => i.name);
    expect(fete.length).toBe(2);
    expect(new Set(fete).size).toBe(2);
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

  it("FTU-1494: the Shop Small panel says where approved listings show and keeps 'Show reviewed' in reach", () => {
    const panel = code("src/pages/admin/sponsors/SbsReviewPanel.tsx");
    expect(panel).not.toContain('href="/gift-guides/small-business-saturday"');
    expect(panel).not.toContain("over now");
    expect(panel).toContain('href="/gift-guides/25-days-sponsors#louisiana-shops"');
  });
});

describe("Q5-123: /25days and the sponsor page sections", () => {
  it("V-574 V-578: sentence-case one-line hero buttons and 'businesses and brands'", () => {
    expect(sponsorPage.entrant.enterCta).toBe("Entry details on Facebook");
    expect(sponsorPage.entrant.subhead).toContain("Louisiana businesses and brands are giving away gifts");
    const css = blankCssComments(read("src/pages/sponsor/sponsor.css"));
    expect(css).toContain(".lh25 .lh25-hero-ctas .lh25-btn { text-transform: none;");
  });

  it("V-575 V-577 FTU-1101: the lineup drops the tracker's notes and a brand's shorter duplicate prize, and keeps the brand on a generic gift", () => {
    const partners = publicPartners();
    expect(partners.length).toBeGreaterThan(20);
    const prizes = partners.flatMap((p) => p.prizes);
    for (const t of prizes) expect(t).not.toMatch(/\((one (set )?(each|per) day|one per winner[^)]*|ships to winner|digital, emailed by the sponsor)\)|\sper winner$/i);
    expect(partners.find((p) => p.brand === "Mind the Skin Labs")?.prizes).toEqual(["1 pack Signal (pre-flare patch) + 1 pack Surge (active-flare patch)"]);
    expect(partners.find((p) => p.brand === "Mary Kay")?.prizes).toEqual(["Mary Kay gift set"]);
    expect(partners.find((p) => p.brand === "Active Beauty")?.prizes).toEqual(["Active Beauty gift"]);
    expect(partners.find((p) => p.brand === "Oyu Botanica")?.prizes).toEqual(["Winter Radiance Duo stocking stuffer"]);
  });

  it("V-580 FTU-1486: the footer's website is an in-app link and the pipes hide on a phone", () => {
    const { container } = inRouter(<Footer />);
    const site = screen.getByTestId("footer-website");
    expect(site.getAttribute("href")).toBe("/");
    expect(site.getAttribute("target")).toBeNull();
    expect(container.querySelectorAll(".lh25-footer-brand .lh25-footer-sep").length).toBe(2);
    expect(blankCssComments(read("src/pages/sponsor/sponsor.css"))).toMatch(/@media \(max-width: 639px\) \{\s*\.lh25-footer-brand \{ display: flex; flex-direction: column;[^}]*\}\s*\.lh25-footer-sep \{ display: none; \}/);
  });

  it("FTU-0064: Explore the site opens our home in the same tab, and the site footer links back to /25days while it runs", () => {
    inRouter(<About />);
    const explore = screen.getByTestId("about-explore");
    expect(explore.getAttribute("href")).toBe("/");
    expect(explore.getAttribute("target")).toBeNull();
    expect(code("src/components/Footer.tsx")).toContain('{Date.now() < GIVEAWAY_LINK_UNTIL && (');
    expect(enPublic["footer.25days"]).toBe("25 Days of Giveaways");
    expect((esPublic as Record<string, string>)["footer.25days"]).toBe("25 Días de sorteos");
  });

  it("FTU-1108 FTU-1496: the FAQ links 'our Facebook post' and the email, same words", () => {
    inRouter(<Faq />);
    const fb = screen.getByTestId("faq-facebook-link");
    expect(fb.getAttribute("href")).toBe(sponsorPage.links.facebookPage);
    expect(fb.closest("p")?.textContent).toBe("How to enter is on our Facebook post.");
    expect(screen.getByTestId("faq-email-link").getAttribute("href")).toBe(`mailto:${sponsorPage.links.email}`);
  });

  it("FTU-1484: a brand that signed up gets no 'Join the Giveaways' banner, and the thank-you has a next step", () => {
    const { container, rerender } = inRouter(<FinalCta />);
    expect(container.textContent).toContain(sponsorPage.finalCta.button);
    rerender(<MemoryRouter><FinalCta done /></MemoryRouter>);
    expect(container.textContent).not.toContain(sponsorPage.finalCta.button);
    const claim = code("src/components/sponsor/ClaimSection.tsx");
    expect(claim).toContain("onDone?.();");
    expect(claim).toContain('data-testid="sponsor-thanks-follow">{C.thankYouNext.follow}</a>');
    expect(code("src/pages/sponsor/SponsorPage.tsx")).toContain("<FinalCta done={signedUp} />");
  });

  it("FTU-1485: after Dec 25 the /25days hero thanks everyone and points to the winners, with no entry button", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-27T18:00:00Z"));
    const { container } = inRouter(<EntrantHero enterUrl="https://www.facebook.com/share/p/entry-post" />);
    expect(container.textContent).toContain("Thank you, Louisiana!");
    expect(container.textContent).not.toContain(sponsorPage.entrant.headlineLead);
    expect(screen.queryByTestId("giveaway-enter")).toBeNull();
    expect(screen.getByTestId("giveaway-winners").textContent).toBe("See the winners on Facebook");
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    cleanup();
    inRouter(<EntrantHero enterUrl="https://www.facebook.com/share/p/entry-post" />);
    expect(screen.getByTestId("giveaway-enter")).toBeTruthy();
  });
});

describe("Q5-126: sponsorPage words", () => {
  it("FTU-1112 FTU-1487 FTU-1118 FTU-1483: Declutter card, no Homes card, tag-you labels, a free-prize hint with no suggested gifts", () => {
    const titles = sponsorPage.about.features.map((f) => f.title);
    expect(titles).toEqual(["Jobs", "Declutter"]);
    const F = sponsorPage.claim.form;
    expect(F.facebook).toBe("Facebook page link (optional, so we can tag you)");
    expect(F.instagram).toBe("Instagram (optional, so we can tag you)");
    expect(F.facebookPlaceholder).toBe("facebook.com/yourbrand");
    expect(code("src/components/sponsor/ClaimSection.tsx")).toContain("placeholder={F.facebookPlaceholder}");
    expect(F.prizeDescriptionHint).toBe("Anything you'd like to give: a product, a gift card, a service or an experience. It should be free for the winner (not a discount).");
    expect(F.prizeDescriptionHint).not.toMatch(/candle|\$50|e\.g\./);
  });
});
