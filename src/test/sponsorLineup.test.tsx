// @mutate src/lib/sponsor/prizeText.ts |   if (p.toLowerCase() === b.toLowerCase()) return ""; |   if (false) return "";
// @mutate src/lib/sponsor/prizeText.ts |   if (p.toLowerCase().startsWith(`${b.toLowerCase()} `)) { |   if (false) {
// @mutate src/components/sponsor/Sections.tsx |   const [all, setAll] = useState(false); |   const [all, setAll] = useState(true);
// @mutate src/pages/sponsor/sponsor.css |   .lh25-lineup-day.lh25-lineup-later { display: none; } |   .lh25-lineup-day.lh25-lineup-later { }
// @mutate src/content/sponsorPage.ts |     websiteButton: "Explore the site", |     websiteButton: "Explore louisianahelpr.com",
// @mutate src/content/sponsorPage.ts |     title: "How it works", |     title: "How It Works",
// @mutate src/components/sponsor/ClaimSection.tsx |           <span>{over ? F.agreeNextYear : F.agree}</span> |           <span>{F.agree} <span className="lh25-req" aria-hidden="true">*</span></span>
// @mutate src/content/sponsorPage.ts |           { brand: "Megan Benoit's Closet", prize: "$30 gift card" }, |           { brand: "Megan Benoit's Closet REMOVED", prize: "$30 gift card" },
// @mutate src/components/sponsor/ClaimSection.tsx |   return Math.max(state.dayCounts[day] ?? 0, lineupCount(day)); |   return state.dayCounts[day] ?? 0;
// @mutate src/content/sponsorPage.ts | Days may still change, so we'll confirm yours by email. | Pick a day.
// @mutate src/pages/sponsor/SponsorPage.tsx | <HowItWorks />\n          <Lineup /> | <HowItWorks />\n          {null}
// @mutate src/pages/sponsor/SponsorPage.tsx | <div className="lh25-main">\n          <Lineup shopLink /> | <div className="lh25-main">\n          {null}
// @mutate src/lib/sponsor/lineup.ts |   return new Set(partners.map((p) => p.brand)).size; |   return partners.length;
/**
 * 25 Days of Louisiana Giveaways: the final lineup (owner 2026-11-16, "update the page ... you'll need to
 * change like each person will have their own day"; Dec 14 gained The Sculpt Society the same day; 2026-11-15, "We can't really do their own day anymore,
 * so remove that").
 *  - the page shows every December day with its brand or brands, exactly the owner's final lineup
 *    (her 25 Days Sponsor Tracker, const S and D), and a shared day says how many winners it has;
 *  - no visitor-facing copy promises a brand its own day or its own spotlight post;
 *  - the lineup carries brand names and prizes only, never an email or phone number;
 *  - a day the lineup lists never reads "Open" on the sign-up calendar.
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { sponsorPage } from "@/content/sponsorPage";
import { NOINDEX_PAGE_META, PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { About, BrandGets, Faq, FinalCta, Hero, HowItWorks, Lineup, PreviewCard, WhatWeAsk, lineupCount, prizeWithoutBrand, publicPartners } from "@/components/sponsor/Sections";
import { ClaimSection, tileCount } from "@/components/sponsor/ClaimSection";
import type { SponsorPublicState } from "@/lib/sponsor/types";
import { blankComments } from "./helpers/blankNonCode";

/**
 * The owner's lineup, day -> brands, exactly her 25 Days Sponsor Tracker's calendar (const D) as of 2026-11-22
 * ~6:30 AM (after the owner's changes the night before): 166 partner slots plus our own card on Dec 25, 167 in all;
 * minus Helping Hands Gallery on Dec 7 (owner 2026-11-21, "respect their No": src/content/sponsorPublicOff.mjs), 166;
 * minus our own $100 Louisiana Helpr gift card on Dec 25 (owner pop-up 2026-11-22 10:02 PM: take it off the giveaway), 165;
 * minus Boston Mints on Dec 11 and Dec 21 (owner 2026-11-22: their 3 lip glosses are one prize on Dec 18), 163;
 * then the owner's 10:35-10:50 PM changes (tracker of 2026-11-22 ~10:52 PM): Ethan's Closet, Wildcat Brothers, The Charmed
 * Page, Sweet Bee Organics, Chattanooga Beard Co. and Pixie Dust placed (+6), K18 one prize on Dec 4 (-1), and Wicks, Hair
 * Fashion and Wanderlust moved days, 168;
 * minus Sprinkle in Time Too on Dec 16 (sign-up said "not OK on the wall", handled like Helping Hands; night audit
 * 2026-11-23 M10: src/content/sponsorPublicOff.mjs), 167;
 * then the Desktop tracker of 2026-11-23 6:26 PM (data/sponsors.js; Placements-1123.md Rounds 1-4): RYSE off Dec 2, 5, 6, 7,
 * 12, 16, 18, 20, 21, 22 (-10; 2 cases on each of its 10 days), Faith & Fire's t-shirt dropped, and Artivism, Victoria Nicole,
 * Kart Ranch, Adagio Teas, Adage Pilates, SEEN and Teleflora placed (+7); Popsy Clothing (Dec 20) is public-off, 164
 * (src/test/sponsorLineupSync1123.test.tsx);
 * then the Desktop tracker of Thu 2026-11-26 1:56 AM: Cure Hydration (Dec 5, credited as a sponsor, owner 11-26), Fleurish
 * Forever (Dec 16) and Escape My Room (Dec 22) placed (+3), 167 (src/test/sponsorLineupSync1126.test.tsx);
 * then the Desktop tracker of Fri 2026-11-27 8:16 PM: Luminous Advanced Aesthetics (Dec 13), Miss Claudia's Vintage
 * Clothing & Costumes (Dec 15), Camellia Point Public House (Dec 18) and Jubilant Soapsetions (Dec 20) placed (+4), 171;
 * then the Desktop tracker of Mon 2026-11-30 (final bundles; snapshot src/test/fixtures/25days-tracker-snapshot.json, guard
 * src/test/sponsorLineupSync1130.test.tsx): K18, Hilma and Arey off (owner 11-30: her own ShopMy gifts, not sponsors),
 * HOTWORX Kenner on 12 days, Haunted History Tours (two cards on Dec 10), 21 Collective, Gently Radiant Skin, Dansko and
 * Blue Bayou Waterpark placed, and days moved to match the final bundles (final tracker of 5:50 PM), 197;
 * then Tue 2026-12-01: TABASCO's hot sauce in its 3 tracker bundles (Days 15, 22, 23; owner ~3:20 PM, the other 9
 * sauces wait on her call), Britt Creates off Day 15, Ethan's Closet to Day 21 and Ripley's Crawfish to Day 22, 200;
 * then the tracker of Tue 2026-12-01 4:56 PM: the other 9 TABASCO sauces placed (owner: "caption and squeeze in a
 * stamp"), one bundle on each of Days 3, 6, 7, 8, 11, 13, 14, 18, 21, 209;
 * then the tracker of Tue 2026-12-01 5:48 PM: RYSE is one 12-pack per winner, one flavor of the winner's choice (owner
 * ~5:55 PM, replacing the Nov 23 "2 cases"), on the same 10 days, still 209;
 * then Mon 2026-12-14 (lineup-sync-1214): the 12 sponsors on the Desktop tracker's calendar but missing from the page
 * (Lost Bayou Ramblers 3; Dream Pairs 7, 14; Sara Cormier Photography 9; Izzat 10; BonWellness 11, 13; Game On Social
 * Hub 12; FUFU&GAGA 12 and Homsee 18, owner OK ~1:30 AM; Xlear / Spry 14, 16; The Blue Rose Catering and Cakes 21;
 * Bellyfire Studios 21; Jarrell Brothers Dairy 24), +15 cards, 224. Helping Hands and Sprinkle stay public-off.
 * (owner rule 2026-11-18: nothing stale anywhere). Drift check against the tracker
 * itself: `node scripts/check-25days-lineup.mjs` (manual; the tracker lives on the owner's Desktop, not in CI).
 */
const FINAL: Record<number, string[]> = {
  1: ["Olivia Grace Photography", "RYSE", "CMI Entertainment: A Christmas Carol", "Rip Van Winkle Gardens", "Paddlewheeler Creole Queen (New Orleans)", "Le Petit Theatre (New Orleans)"],
  2: ["Texas Beard Company", "World Ballet Company: The Nutcracker", "Cher Bebe Embroidery", "Wicks NOLA Candle Company", "Suzi Marques Photography", "Dupuy's Abbeville", "Wanderlust by Abby", "HOTWORX Kenner (Chateau Blvd)"],
  3: ["Tevin Lewis, District 2 Alderman", "RYSE", "Crabtrap Functional Fitness", "Bake & Brush", "Everyday Dose", "Birdwell's", "Suzi Marques Photography", "Cajun Fiya", "TABASCO", "Lost Bayou Ramblers"],
  4: ["RYSE", "Monarch Books (Baton Rouge)", "Kate McLeod", "Tays Sweet Shop", "Jessica Lanham Photography", "HOTWORX Kenner (Chateau Blvd)", "21 Collective", "Dansko"],
  5: ["Oyu Botanica", "Breads and Sweets by Babs", "AllWays Lounge & Cabaret (New Orleans)", "Jessica Lanham Photography", "SEEN", "Cure Hydration", "HOTWORX Kenner (Chateau Blvd)", "Cajun Fiya"],
  6: ["Mystic Forests Nursery", "homerunPET", "Jessica Lanham Photography", "Hair Fashion and Spa (Opelousas)", "Cat 5 Fishing Charters (Lake Charles)", "Faulk's Game Call Co.", "FELCO North America", "Cajun Fiya", "TABASCO"],
  7: ["Ace Bungee Fitness", "Wicks NOLA Candle Company", "Mind the Skin Labs", "Faith & Fire BBQ", "IOKA Skin+Science", "Mind the Skin Labs", "Cajun Fiya", "TABASCO", "Dream Pairs"],
  8: ["RYSE", "Timeless Skin Care", "Written on the River", "Tays Sweet Shop", "Active Beauty", "Candle Bloom Confections", "God's Country RV Resort", "HOTWORX Kenner (Chateau Blvd)", "TABASCO"],
  9: ["RYSE", "Let's Create LLC", "CHIC by dmo", "Suzi Marques Photography", "City Sightseeing New Orleans", "Adage Pilates Centre", "Botanical Nail and Skin Studio", "Cajun Fiya", "Sara Cormier Photography"],
  10: ["RYSE", "GentleStyle Brush (CLM Creations)", "Restore Hyper Wellness Mandeville", "Everyday Dose", "RoseMae Eimear Creations", "Artivism Dance Theatre", "HOTWORX Kenner (Chateau Blvd)", "Haunted History Tours (New Orleans)", "Haunted History Tours (New Orleans)", "Izzat"],
  11: ["RYSE", "aosu", "Beaver's Abundance", "Celebration Station (Baton Rouge)", "Ripley's Crawfish", "Suzi Marques Photography", "Wanderlust by Abby", "HOTWORX Kenner (Chateau Blvd)", "aosu", "TABASCO", "BonWellness"],
  12: ["Criquet Shirts", "Oyu Botanica", "Tree Frogs Adventure Park", "Tays Sweet Shop", "IDRA Wellness", "Suzi Marques Photography", "Wicks NOLA Candle Company", "HOTWORX Kenner (Chateau Blvd)", "Game On Social Hub", "FUFU&GAGA"],
  13: ["RYSE", "The Crab Man Plus", "Hello Darlin'", "Luminous Advanced Aesthetics", "Perfectly Planned Events", "Cajun Belle Studio", "Cajun Fiya", "Wholy Matcha", "TABASCO", "BonWellness"],
  14: ["Crew Dog", "Aeva Beauty", "The Sculpt Society", "Rock Bottom Golf", "Wildcat Brothers Distilling", "Gently Radiant Skin", "Everyday Dose", "Cajun Fiya", "TABASCO", "Dream Pairs", "Xlear / Spry"],
  15: ["RYSE", "Zydeco Chop Chop", "Sky & Sol", "Cat Lady / CatLadyBox", "Whimsies from Within", "Tufted Artworks", "Miss Claudia's Vintage Clothing & Costumes", "TABASCO"],
  16: ["GoodWolf Power Yoga", "Handmade By Hayli", "Tays Sweet Shop", "3 Redneck Tenors", "Forgiven Hearts", "Fleurish Forever", "Suzi Marques Photography", "The Charmed Page Bookstore", "Xlear / Spry"],
  17: ["Dolly's Boutique", "LMNT", "Bayou Grace Outfitters", "Wicks NOLA Candle Company", "Accesorios Para Niñas", "Jessica Lanham Photography", "HOTWORX Kenner (Chateau Blvd)", "Cajun Fiya"],
  18: ["Boston Mints", "Basic Bee", "Saranoni", "Megan Benoit's Closet", "BIME Beauty", "Pixie Dust Biodegradable Glitter (New Orleans)", "Camellia Point Public House", "HOTWORX Kenner (Chateau Blvd)", "TABASCO", "Homsee"],
  19: ["Ty's Boutique Shop", "RYSE", "Hannahbelle Photography", "Everyday Dose", "Tushbaby", "Manta Sleep", "HOTWORX Kenner (Chateau Blvd)", "Cajun Fiya"],
  20: ["Proof & Pour Wax Co.", "Tiffany Morton Cosmetic Tattooing", "Krazy Bull Kreations", "Salty Cat", "Tays Sweet Shop", "Jubilant Soapsetions", "Escape My Room"],
  21: ["The Soft Life Collective", "David Rabalais", "Phyllis Guy Dance Center", "Ethan's Closet Children's Boutique & Little Feet", "Wanderlust by Abby", "Sweet Bee Organics", "HOTWORX Kenner (Chateau Blvd)", "Cajun Fiya", "TABASCO", "The Blue Rose Catering and Cakes", "Bellyfire Studios"],
  22: ["LMNT", "Bashi", "Barclell Photography", "Ripley's Crawfish", "Wicks NOLA Candle Company", "Chattanooga Beard Co.", "Ripley's Crawfish", "Ripley's Crawfish", "Cajun Fiya", "TABASCO"],
  23: ["Bashi", "Mary Kay", "Victoria Nicole Fine Art Portraits", "Jaboom Baits", "SRI Labs", "Deming Delights", "Cajun Fiya", "TABASCO"],
  24: ["LMNT", "Tays Sweet Shop", "Bashi", "Playtopia Lafayette", "Summar T. Photography", "HOTWORX Kenner (Chateau Blvd)", "Kart Ranch", "Blue Bayou Waterpark (Baton Rouge)", "Jarrell Brothers Dairy"],
  25: ["Proof & Pour Wax Co.", "Bashi", "Mind the Skin Labs", "HOTWORX Denham Springs", "Grand Kyiv Ballet: Swan Lake (Symphony of Lights)", "Adagio Teas", "Teleflora", "Haylie Rudisill · Custom wreath sashes"],
};


const NO_DB: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };

freezeSponsorSeason();

describe("the final lineup", () => {
  it("lists every day 1-25 with exactly the owner's brands, in order (inventory floor)", () => {
    const days = sponsorPage.lineup.days;
    expect(days.length).toBeGreaterThan(24);
    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    const got = Object.fromEntries(days.map((d) => [d.day, d.partners.map((p) => p.brand)]));
    expect(got).toEqual(FINAL);
    for (const d of days) for (const p of d.partners) expect(p.prize.trim().length, `Dec ${d.day} ${p.brand} prize`).toBeGreaterThan(2);
    // 224 cards (2026-12-14: the 12 tracker sponsors missing from the page, FUFU&GAGA and Homsee included, +15 cards); 209 cards (2026-12-01 4:56 PM: TABASCO on 9 more days, all 12 placed); 200 cards (2026-12-01: TABASCO on Days 15, 22, 23; Britt Creates off Day 15); 198 cards (audit 12-1 #13: Wholy Matcha, Day 13, tracker Nov 30 10:08 PM); 197 at the 2026-11-30 ~6 PM sync (see FINAL); 171 after the 2026-11-27 sync; 167 after the 2026-11-26 sync; 164 after the 2026-11-23 sync; before it, 167: the tracker export of 2026-11-22 minus the two public-off sponsors, our own Dec 25 gift card and Boston Mints' Dec 11 + 21 glosses (owner 2026-11-22; 2026-11-19: show the
    // full sponsor list), and no brand twice on one day (each partner's row is keyed by its brand).
    expect(days.reduce((n, d) => n + d.partners.length, 0)).toBe(224);
    // The exceptions, from the final tracker (2026-11-30 5:50 PM): a sponsor with a prize in two bundles on one day
    // (two winners), e.g. Haunted History Tours' two gift cards on Dec 10. Listed once per repeat.
    const TWICE: Record<number, string[]> = {
      7: ["Mind the Skin Labs"],
      10: ["Haunted History Tours (New Orleans)"],
      11: ["aosu"],
      22: ["Ripley's Crawfish", "Ripley's Crawfish"], // 3 Ripley's rows after the 12-1 Ethan's/Ripley's swap (tracker 4:31 PM)
    };
    for (const d of days) {
      const brands = d.partners.map((p) => p.brand);
      expect(brands.filter((b, i) => brands.indexOf(b) !== i), `Dec ${d.day}`).toEqual(TWICE[d.day] ?? []);
    }
  });

  it("renders every brand once, A to Z, with its prizes and no day (owner rule 2026-11-17)", () => {
    render(<MemoryRouter><Lineup /></MemoryRouter>);
    const cards = screen.getAllByTestId("lineup-partner");
    const brands = [...new Set(Object.values(FINAL).flat())];
    expect(cards.length).toBeGreaterThan(50);
    expect(cards.length).toBe(brands.length);
    const shown = cards.map((c) => c.querySelector(".lh25-lineup-brand")?.textContent ?? "");
    expect([...shown].sort()).toEqual([...brands].sort());
    expect(shown).toEqual([...shown].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
    expect(screen.queryByText(/^\d+ winners$/)).toBeNull();
  });

  it("both pages mount the lineup: the brand page after How it works, the entrant page first in its main", () => {
    // SponsorPage draws two pages (/sponsor and /25days) and each mounts <Lineup /> itself, so "the file has a
    // <Lineup />" stayed green with the brand page's mount removed (Vacuity survivor, 2026-12-01). Each mount is
    // pinned by its place, and the count says there is no third.
    const src = blankComments(fs.readFileSync(path.resolve(__dirname, "../pages/sponsor/SponsorPage.tsx"), "utf8"));
    // FTU-1091 (audit 12-3): the entrant page's mount adds the sponsors' gift guide link (shopLink).
    expect(src.match(/<Lineup( shopLink)? \/>/g) ?? []).toHaveLength(2);
    expect(src).toMatch(/<HowItWorks \/>\s*<Lineup \/>\s*<BrandGets \/>/);
    // FTU-1479: the entrant page's wall comes in as a prop once the on/off read answers.
    expect(src).toMatch(/<div className="lh25-main">\s*<Lineup shopLink \/>\s*\{wall\}/);
  });

  it("carries brand names and prizes only: no email address or phone number", () => {
    const text = JSON.stringify(sponsorPage.lineup);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(text).not.toMatch(/\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/);
  });

  it("a day the lineup lists never reads Open on the sign-up calendar, even with no sign-up row", () => {
    expect(tileCount(NO_DB, 4)).toBe(8); // 2026-11-30 sync: K18 off; HOTWORX Kenner, 21 Collective + Dansko on
    expect(tileCount(NO_DB, 25)).toBe(8); // our own gift card off (owner 2026-11-22); Adagio Teas + Teleflora on (2026-11-23); Haylie on (2026-11-30)
    expect(tileCount(NO_DB, 24)).toBe(9); // Jarrell Brothers Dairy on (2026-12-14)
    expect(tileCount(NO_DB, 14)).toBe(11); // TABASCO squeezed in as a 9th (2026-12-01 4:56 PM); Dream Pairs + Xlear / Spry (2026-12-14)
    expect(tileCount(NO_DB, 8)).toBe(9); // TABASCO squeezed in as a 9th (2026-12-01 4:56 PM)
    expect(tileCount(NO_DB, 12)).toBe(10); // Game On Social Hub + FUFU&GAGA on (2026-12-14)
    expect(tileCount(NO_DB, 1)).toBe(6);
    expect(tileCount(NO_DB, 3)).toBe(10); // TABASCO squeezed in as a 9th (2026-12-01 4:56 PM); Lost Bayou Ramblers (2026-12-14)
    expect(tileCount(NO_DB, 5)).toBe(8); // Cure Hydration on (2026-11-26); 2026-11-30 final bundles
    expect(tileCount(NO_DB, 10)).toBe(9); // HOTWORX Kenner + two Haunted History cards on (2026-11-30): 9 prizes, 8 brands (#81); Izzat (2026-12-14)
    expect(tileCount({ dayCounts: { 2: 9 } }, 2)).toBe(9); // a higher sign-up count wins (Dec 2 lists 8 since the 2026-11-30 sync)
    // Before the giveaways start, so no day is Done yet (audit 12-1 #12 closes today and earlier days).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 10, 30, 12));
    onTestFinished(() => { vi.useRealTimers(); });
    render(<ClaimSection state={NO_DB} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />);
    const day4 = screen.getByRole("button", { name: /^December 4,/ });
    expect(day4.textContent).toContain("8 brands");
    expect(screen.getByRole("button", { name: /^December 17,/ }).textContent).toContain("8 brands");
  });

  it("#81: a day tile counts each brand once, even when it gives more than one prize that day", () => {
    const days = sponsorPage.lineup.days;
    expect(days.length).toBeGreaterThan(20);
    for (const d of days) expect(lineupCount(d.day), `Dec ${d.day}`).toBe(new Set(d.partners.map((p) => p.brand)).size);
    // As of 2026-12-02, Dec 22 lists Ripley's Crawfish three times (three $25 certificates): 9 rows, 7 brands.
    const dec22 = days.find((d) => d.day === 22)!;
    expect(dec22.partners.filter((p) => p.brand === "Ripley's Crawfish").length).toBeGreaterThan(1);
    expect(lineupCount(22)).toBeLessThan(dec22.partners.length);
    expect(tileCount(NO_DB, 22)).toBe(lineupCount(22));
  });
});

describe("owner 2026-11-17: entry rules and the days-may-change note", () => {
  const NOTE = "Days may still change as the calendar fills up. We'll confirm your day by email before it goes live.";

  it("the sample post says no entry method (owner 2026-11-19: don't say exactly what the plan is)", () => {
    render(<MemoryRouter><PreviewCard /></MemoryRouter>);
    // FTU-1476, FTU-1109 (audit 12-3): the sample is itself the post, so it thanks the sponsor instead of pointing at "our Facebook post".
    expect(document.body.textContent).toContain("Thank you so much for making today possible!");
    expect(document.body.textContent).not.toMatch(/to enter:|share this post|tag 2/i);
    expect(document.body.textContent).not.toMatch(/favorite holiday tradition/);
  });

  it("the note shows by the day picker and in the days FAQ (the public lineup is undated)", () => {
    render(
      <MemoryRouter>
        <Lineup />
        <ClaimSection state={NO_DB} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />
        <Faq />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("lineup-days-note")).toBeNull();
    expect(screen.getByTestId("claim-days-note").textContent).toBe(sponsorPage.claim.intro);
    expect(sponsorPage.claim.intro).toContain("Days may still change, so we'll confirm yours by email.");
    expect(sponsorPage.faq.items.find((i) => i.q === "Can I sponsor more than one day?")?.a).toContain(NOTE);
  });
});

describe("no copy promises a brand its own day or its own spotlight (owner 2026-11-15)", () => {
  const PROMISE = /own (spotlight|day)|spotlight post|your spotlight|claim (your|my) day|sponsor a day/i;

  it("the rendered page sections", () => {
    const { container } = render(
      <MemoryRouter>
        <Hero greetingBrand={null} />
        <About />
        <HowItWorks />
        <Lineup />
        <BrandGets />
        <WhatWeAsk />
        <PreviewCard />
        <ClaimSection state={NO_DB} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />
        <Faq />
        <FinalCta />
      </MemoryRouter>,
    );
    const text = container.textContent ?? "";
    expect(text.length).toBeGreaterThan(2000);
    expect(text).not.toMatch(PROMISE);
    // The shared-day FAQ is open about it.
    // FTU-1473 (audit 12-3): prizes are bundled now, so it no longer promises each brand its own winner.
    expect(text).toContain("every brand is featured and tagged in that day's post");
  });

  it("every string in the content file and the link previews", () => {
    const strings: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(sponsorPage);
    walk([NOINDEX_PAGE_META["/sponsor"], PUBLIC_PAGE_META["/25days"]]);
    expect(strings.length).toBeGreaterThan(150);
    expect(strings.filter((s) => PROMISE.test(s))).toEqual([]);
  });
});

describe("lineup polish (design audit r2 #18, #19; display only, the owner's data is untouched)", () => {
  const CSS = fs.readFileSync(path.resolve(__dirname, "../pages/sponsor/sponsor.css"), "utf8");

  it("a brand on several days is one card listing each distinct prize once", () => {
    const days = [1, 2, 3].map((day) => ({ day, partners: [{ brand: "B", prize: day < 3 ? "Mug" : "Hat" }, { brand: "a", prize: "Pen" }] }));
    expect(publicPartners(days as unknown as typeof sponsorPage.lineup.days)).toEqual([
      { brand: "a", prizes: ["Pen"], page: null },
      { brand: "B", prizes: ["Mug", "Hat"], page: null },
    ]);
  });

  it("a prize never repeats its brand: a leading brand name is dropped, a prize that is only the brand is hidden", () => {
    expect(prizeWithoutBrand("GentleStyle", "GentleStyle Brush")).toBe("Brush");
    expect(prizeWithoutBrand("GentleStyle Brush", "GentleStyle Brush")).toBe("");
    expect(prizeWithoutBrand("Bashi", "Bashi - gift set")).toBe("Gift set");
    expect(prizeWithoutBrand("RYSE", "A 12-pack of RYSE Fuel ($30)")).toBe("A 12-pack of RYSE Fuel ($30)");
    render(<MemoryRouter><Lineup /></MemoryRouter>);
    let checked = 0;
    for (const li of screen.getAllByTestId("lineup-partner")) {
      const brand = li.querySelector(".lh25-lineup-brand")?.textContent ?? "";
      for (const el of li.querySelectorAll(".lh25-lineup-prize")) {
        const prize = el.textContent ?? "";
        expect(prize.toLowerCase().startsWith(`${brand.toLowerCase()} `), brand).toBe(false);
        expect(prize.toLowerCase() === brand.toLowerCase(), brand).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it("only the first 12 partners show at first, at every width; one button shows the rest", () => {
    render(<MemoryRouter><Lineup /></MemoryRouter>);
    const cards = () => screen.getAllByTestId("lineup-partner");
    const later = () => cards().filter((c) => c.classList.contains("lh25-lineup-later")).length;
    expect(cards().length).toBeGreaterThan(12);
    expect(later()).toBe(cards().length - 12);
    fireEvent.click(screen.getByRole("button", { name: `Show all ${cards().length} sponsors` }));
    expect(later()).toBe(0);
    expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
    // V-572, V-582 (audit 12-3): a later card is hidden at every width (desktop was a 6,000px wall), and the button row is never hidden.
    expect(CSS).toMatch(/(^|\n)\.lh25-lineup-day\.lh25-lineup-later \{ display: none; \}/);
    expect(CSS).not.toMatch(/\.lh25-lineup-more-row \{ display: none; \}/);
  });

  it("each business name links to its own page (website, Facebook or Instagram) in a new tab; no contact details", () => {
    render(<MemoryRouter><Lineup /></MemoryRouter>);
    const links = screen.getAllByTestId("lineup-partner").map((c) => c.querySelector("a.lh25-lineup-brand")).filter((a): a is HTMLAnchorElement => !!a);
    // Holiday audit C4 (11-20): the names with no Facebook link get their website or Instagram (sponsorPage.lineup.links).
    expect(links.length).toBeGreaterThan(80);
    for (const a of links) {
      expect(a.getAttribute("href")).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//);
      expect(a.getAttribute("href")).not.toMatch(/mailto:|tel:|@/);
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toContain("noopener");
    }
    // Every link key is a brand that is on the page (no stale link).
    const brands = new Set(Object.values(FINAL).flat());
    expect(Object.keys(sponsorPage.lineup.links).filter((b) => !brands.has(b))).toEqual([]);
  });
});

describe("25 Days copy polish (design audit r2 #25, #26; area 01 #4, #14)", () => {
  it("the site button says Explore the site", () => {
    expect(sponsorPage.about.websiteButton).toBe("Explore the site");
    render(<MemoryRouter><About /></MemoryRouter>);
    expect(screen.getByText("Explore the site")).toBeTruthy();
  });

  it("section headings are sentence case (only the first word and proper names capitalised)", () => {
    const C = sponsorPage;
    const headings = [C.howItWorks.title, C.brandGets.title, C.whatWeAsk.title, C.reach.title, C.preview.title, C.lineup.title, C.testimonials.title, C.claim.title, C.faq.title, C.hero.headlineLead];
    // Floor 10 -> 9: C.rules.title left with the rules (owner 2026-11-21: "All the rules will be on Facebook not our website.").
    expect(headings.length).toBeGreaterThan(9);
    const PROPER = new Set(["Louisiana", "Helpr", "I'm", "Lexi!"]);
    for (const h of headings) {
      const words = h.replace(/^[^A-Za-z]+/, "").split(/\s+/).slice(1);
      for (const w of words) {
        const after = h.includes("? ") && h.split("? ")[1].startsWith(w);
        if (PROPER.has(w) || after || !/^[A-Z]/.test(w)) continue;
        throw new Error(`"${h}": "${w}" should be lower case`);
      }
    }
  });

  it("the agree box has no lone required star", () => {
    const NO_DB2: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };
    const { container } = render(<ClaimSection state={NO_DB2} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />);
    const agree = container.querySelector("#lh25-agree")?.closest("label");
    expect(agree).not.toBeNull();
    expect(agree?.textContent).not.toContain("*");
  });
});
