/**
 * Audit 12-27, the 25 Days sponsors shop page (/gift-guides/25-days-sponsors).
 *   PUB-07: every business on the thank-you wall (src/content/sponsorPage.ts) is on the shop page and the other way round.
 *           Seven were missing, and one was here that never ran in the 25 days.
 *   PUB-09: a prize reads "Gave: Gift card" once the giveaway is over, on its own line under the name.
 *   PUB-13: the two finished Strand shows link the company's own site, not a ticket page that is gone.
 *
 * @mutate src/content/giftGuidePicks/25-days-sponsors.json | "href":"https://worldballetcompany.com/" | "href":"https://thestrandtheatre.com/shows/world-ballet-company-nutcracker-with-a-live-orchestra/"
 * @mutate src/content/giftGuidePicks/25-days-sponsors.json | "brand":"BonWellness" | "brand":"Another Brand"
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | {giveawayOver() ? G.sponsorPrizeLeadOver : G.sponsorPrizeLead} | {G.sponsorPrizeLead}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | [data-gift-prize]{grid-column:1/-1; | [data-gift-prize]{grid-column:2;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SPONSORS from "@/content/giftGuidePicks/25-days-sponsors.json";
import { sponsorPage } from "@/content/sponsorPage";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { PickRow } from "@/pages/info/giftGuides/GiftGuideView";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
/** "Le Petit Theatre (New Orleans)" -> "Le Petit Theatre": the business without its town, event or second name. */
const short = (s: string) => s.split(/\s*[:(·]\s*/)[0].replace(/\s*\/.*$/, "").trim();

/** The wall's name -> the shop card's, only where the two are spelled differently. */
const OTHER_NAME: Record<string, string> = {
  "David Rabalais": "The Fois",
  "3 Redneck Tenors": "The Strand Theatre",
  "GentleStyle Brush": "CLM Creations",
  "AllWays Lounge & Cabaret": "The AllWays Lounge & Cabaret",
};

describe("PUB-07: the wall and the shop page thank the same businesses", () => {
  const wall = [...new Set(sponsorPage.lineup.days.flatMap((d) => d.partners.map((p) => short(p.brand))))].filter((b) => b !== "Louisiana Helpr");
  const cards = SPONSORS.picks.map((p) => ({ name: p.name, key: fold(p.brand) }));
  const matches = (w: string, key: string) => {
    const k = fold(OTHER_NAME[w] ?? w);
    return key.startsWith(k) || k.startsWith(key);
  };

  it("nobody on the wall is missing from the shop page", () => {
    expect(wall.length).toBeGreaterThan(140);
    expect(wall.filter((w) => !cards.some((c) => matches(w, c.key)))).toEqual([]);
  });

  it("nobody is on the shop page who is not on the wall, and the two counts are the same", () => {
    expect(cards.filter((c) => !wall.some((w) => matches(w, c.key))).map((c) => c.name)).toEqual([]);
    expect(cards.length).toBe(wall.length);
  });
});

describe("PUB-13: a finished show's card", () => {
  it("links the company's own site, says the day it ran and shows no ticket price", () => {
    const shows = SPONSORS.picks.filter((p) => /Christmas Carol|Nutcracker/.test(p.name));
    expect(shows.map((p) => p.href)).toEqual(["https://www.cmientertainment.com/", "https://worldballetcompany.com/"]);
    for (const p of shows) {
      expect(p.line).toMatch(/on December \d, 2026\.$/);
      expect("price" in p, p.name).toBe(false);
    }
    // Their old ticket pages answer 404 since the shows ended (checked 2026-12-28).
    expect(JSON.stringify(SPONSORS)).not.toMatch(/season-42-a-christmas-carol|world-ballet-company-nutcracker/);
  });
});

describe("PUB-09: what a sponsor gave", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  const pick = { name: "The Fois", brand: "The Fois", href: "https://davidrabalaisfilm.com/", store: "sponsor", line: "", giftType: "Product" } as unknown as CatalogPick;
  const said = (iso: string) => {
    vi.setSystemTime(new Date(iso));
    const text = render(<MemoryRouter><ol><PickRow pick={pick} guide="25-days-sponsors" /></ol></MemoryRouter>).container.querySelector("[data-gift-prize]")?.textContent;
    cleanup();
    return text;
  };

  it("reads Giving away until 7 PM on December 25, then Gave", () => {
    expect(said("2026-12-26T00:59:00Z")).toBe("Giving away: One of their products");
    expect(said("2026-12-26T01:00:00Z")).toBe("Gave: One of their products");
    expect(said("2027-01-02T18:00:00Z")).toBe("Gave: One of their products");
    expect([G.sponsorPrizeLeadOver, giftGuidesEs.sponsorPrizeLeadOver]).toEqual(["Gave: ", "Regaló: "]);
  });

  it("the prize and the small notes have their own full line, never the narrow price column", () => {
    const rule = /\.gg-list \.gg-nm \.gg-nm-meta\.gg-nm-note,\.gg-list \.gg-nm \.gg-nm-meta\[data-gift-prize\]\{([^}]*)\}/.exec(GIFT_GUIDES_CSS)?.[1] ?? "";
    expect(rule).toContain("grid-column:1/-1;");
    expect(rule).toContain("grid-row:auto;");
  });
});
