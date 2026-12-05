/**
 * Fix queue 2026-12-03, Q5-125 (the /sponsor page, src/content/sponsorPage.ts, part 1 of 2). One test per finding,
 * named with its id; the copy-only findings share one test each. Moved here from q5-130.test.tsx so this packet gets
 * its own claim and review.
 *
 * Not done in this packet (left open): V-587 (prize text rewrite: each prize needs the sponsor's real item name),
 * V-592 (prize delivery options wording), V-596 (phone form tap targets).
 *
 * @mutate src/components/sponsor/ClaimSection.tsx |         <StarRule className="lh25-title-rule" /> |         <StarRule />
 * @mutate src/content/sponsorPage.ts |     primaryCta: "Become a sponsor 🎁", |     primaryCta: "Join the Giveaways 🎁",
 * @mutate src/pages/sponsor/sponsor.css |   .lh25-grid-gets > .lh25-card { flex: 0 1 calc((100% - 48px) / 4); } |   .lh25-grid-gets > .lh25-card { flex: 0 1 calc((100% - 32px) / 3); }
 * @mutate src/pages/sponsor/SponsorPage.tsx |           <Founder photoUrl={photoUrl} />\n | <About />\n          <Founder photoUrl={photoUrl} />\n
 */
import { cleanup, render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { ClaimSection } from "@/components/sponsor/ClaimSection";
import { BrandGets, Footer, Hero, publicPartners } from "@/components/sponsor/Sections";
import { sponsorPage as C } from "@/content/sponsorPage";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import type { SponsorPublicState } from "@/lib/sponsor/types";
import { blankComments } from "../helpers/blankNonCode";

const ROOT = path.resolve(__dirname, "../../..");
const read = (f: string) => blankComments(fs.readFileSync(path.join(ROOT, f), "utf8"));
const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };

afterEach(cleanup);

describe("Q5-125: /sponsor", () => {
  it("V-588: Mind the Skin Labs' prize reads once", () => {
    const mts = publicPartners().find((p) => p.brand === "Mind the Skin Labs");
    expect(mts?.prizes).toEqual(["1 pack Signal (pre-flare patch) + 1 pack Surge (active-flare patch)"]);
  });

  it("V-589: the four 'What your brand gets' cards sit in one row on desktop", () => {
    const css = read("src/pages/sponsor/sponsor.css");
    expect(css).toContain(".lh25-grid-gets > .lh25-card { flex: 0 1 calc((100% - 48px) / 4); }");
    expect(C.brandGets.items.length).toBe(4);
  });

  it("V-590: the sponsor wall card promises a name and prize, not a logo", () => {
    render(<MemoryRouter><BrandGets /></MemoryRouter>);
    expect(document.body.textContent).toContain("Your name and prize on the 25 Days page all month, linked to your site.");
    expect(document.body.textContent).not.toContain("Your logo on the 25 Days page");
  });

  it("V-591: 'Day 3 of 25' stays on one line", () => {
    expect(C.hero.countdownLive.replace("{day}", "3")).toBe("Live now · Day 3 of 25");
  });

  it("V-594, FTU-1110, FTU-1111: the title's divider gap, the ask said once, 'sponsor' wording", () => {
    render(<MemoryRouter><ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} /></MemoryRouter>);
    expect(document.querySelector("#lh25-claim + .lh25-star-rule")?.classList.contains("lh25-title-rule")).toBe(true);
    expect(screen.getByRole("heading", { name: "Become a sponsor" })).toBeTruthy();
    // FTU-1110: "pick a day" is asked once (the deadline line), not again in the intro above it.
    expect((document.body.textContent?.match(/[Pp]ick (one|any) day/g) ?? []).length).toBe(1);
    expect(document.body.textContent).not.toMatch(/partner/i);
    expect(C.howItWorks.steps[0].body).toMatch(/^Choose any day still to come \(or several!\)\./);
  });

  it("FTU-1111: the hero and final buttons say 'Become a sponsor', with a line for entrants; the tab says sponsor", () => {
    render(<MemoryRouter><Hero greetingBrand={null} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Become a sponsor 🎁" })).toBeTruthy();
    const enter = screen.getByTestId("sponsor-enter-line").querySelector("a");
    expect(enter?.textContent).toBe("Here to enter? How to enter is on our Facebook post.");
    expect(enter?.getAttribute("href")).toBe(C.links.facebookPage);
    expect(C.finalCta.button).toBe("Become a sponsor");
    const meta = NOINDEX_PAGE_META["/sponsor"];
    expect(meta.title).toMatch(/^Become a sponsor of the 25 Days/);
    expect(JSON.stringify(meta)).not.toMatch(/partner|Join the giveaways/i);
  });

  it("V-593: 'What is Louisiana Helpr?' comes after the sign-up, and does not lean on the word Declutter", () => {
    const src = read("src/pages/sponsor/SponsorPage.tsx");
    expect(src.indexOf("<About />")).toBeGreaterThan(src.indexOf("<ClaimSection"));
    expect(src.indexOf("<About />")).toBeLessThan(src.indexOf("<Faq />"));
    expect(C.about.body).not.toMatch(/with Declutter/);
    expect(C.about.bodyWithGroup).not.toMatch(/with Declutter/);
  });

  it("V-595: the phone footer never ends a line on '|'", () => {
    render(<MemoryRouter><Footer /></MemoryRouter>);
    const seps = document.querySelectorAll(".lh25-footer-brand .lh25-footer-sep");
    expect(seps.length).toBe(2);
    const css = read("src/pages/sponsor/sponsor.css");
    expect(css).toMatch(/@media \(max-width: 639px\) \{\s*\.lh25-footer-brand \{ display: flex; flex-direction: column;[^}]*\}\s*\.lh25-footer-sep \{ display: none; \}/);
  });

  it("FTU-1102, FTU-1489: sponsors with a page in the tracker are now linked", () => {
    const linked = new Map(publicPartners().map((p) => [p.brand, p.page]));
    for (const b of ["Teleflora", "Texas Beard Company", "Birdwell's", "CHIC by dmo", "Restore Hyper Wellness Mandeville", "Tree Frogs Adventure Park", "GoodWolf Power Yoga", "BIME Beauty", "Jaboom Baits", "Adage Pilates Centre", "Cajun Fiya", "Accesorios Para Niñas", "HOTWORX Kenner (Chateau Blvd)"]) {
      expect(linked.get(b), b).toMatch(/^https:\/\/www\.(facebook|instagram)\.com\//);
    }
    expect(C.lineup.intro).toContain("Tap a name with ↗");
  });

  it("FTU-1103, FTU-1488, FTU-1106: brands as well as businesses, a thank-you wall title, a website error that gives the right fix", () => {
    expect(C.entrant.subhead).toBe("Every day from December 1 to 25, Louisiana businesses and brands are giving away gifts to Louisiana neighbors.");
    expect(C.entrant.businessAsk).toBe("Have a business or brand?");
    expect(C.sponsorWall.title).toBe("Thank you to our sponsors");
    expect(C.claim.errors.url).toBe("Enter your full web address, like yourbrand.com");
  });
});
