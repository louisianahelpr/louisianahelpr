/**
 * Audit 11-30 gift guides #57 (Cyber Monday code cards + FAQ) and #102 (/llms.txt). DSW said "Starts Nov 29" after it
 * had started; Bon Wellness showed "20% off" twice with its two codes split by a gap; Bonheur's offers and codes read
 * in opposite orders (the best code's chip sat at the card's foot); the FAQ said "Cadets's"; /llms.txt still named
 * the Black Friday and Small Business Saturday pages (removed 11-29). #107: the hub's 25 Days card said nothing of when
 * it starts and had no sponsors link. #56: nothing in the hub's main column pointed at Cyber Monday.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideGiveawayCard.tsx |   if (today <= "2026-12-25") return G.giveaways.dayOf(Number(today.slice(8, 10))); |   if (today <= "2026-12-25") return null;
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx |   const cyberMonday = cm && today <= cm.day ? cm : null; |   const cyberMonday = cm;
 * @mutate src/content/giftGuideDeals.mjs | start ? (start > today ? `Starts ${shortDay(start)}` : "") | start ? `Starts ${shortDay(start)}`
 * @mutate src/lib/guideQa.mjs | ${possessive(d.brand)} ends | ${d.brand}'s ends
 * @mutate src/pages/info/giftGuides/GiftGuideDealCards.tsx |     if (g) g.codes.push(c); |     if (false) g.codes.push(c);
 * @mutate scripts/generate-llms-txt.mjs | (for her, for him, for kids), a Holiday Deals page, | (for her, for him, for kids), Black Friday, Small Business Saturday and Cyber Monday deal pages,
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DEALS_WORDS } from "@/content/giftGuideDeals.mjs";
import { possessive } from "@/lib/guideQa.mjs";
import { CodeCards } from "@/pages/info/giftGuides/GiftGuideDealCards";
import CODES from "@/content/giftGuideCodes.json";
import { blankComments } from "./helpers/blankNonCode";
import { buildLlmsTxt } from "../../scripts/generate-llms-txt.mjs";

type Code = { store: string; code: string; offer: string; href?: string; starts?: string; expires?: string };
const codesOf = (store: string) => ((CODES as unknown as { codes: Code[] }).codes).filter((c) => c.store === store);

describe("Cyber Monday code cards and FAQ words (audit 11-30 #57)", () => {
  it("'Starts' only for a start still to come", () => {
    expect(DEALS_WORDS.runs("2026-11-29", null, "2026-11-30")).toBe("");
    expect(DEALS_WORDS.runs("2026-12-01", null, "2026-11-30")).toBe("Starts Dec 1");
    expect(DEALS_WORDS.runs("2026-11-29", "2026-12-02", "2026-11-30")).toBe("Nov 29 – Dec 2");
  });

  it("a name ending in s takes a bare apostrophe", () => {
    expect(possessive("Cadets")).toBe("Cadets'");
    expect(possessive("DSW")).toBe("DSW's");
    expect(blankComments(readFileSync("src/lib/guideQa.mjs", "utf8"))).not.toMatch(/\$\{d\.brand\}'s/);
  });

  it("Bon Wellness: one offer line over its one code (LEXI20 retired 12-01, superseded by LEXILOMBAS20); Bonheur: each offer right above its own code", () => {
    const bon = codesOf("Bon Wellness");
    const bonheur = codesOf("Bonheur Jewelry").filter((c) => !c.starts);
    expect(bon.map((c) => c.code)).toEqual(["LEXILOMBAS20"]);
    expect(bonheur.length).toBeGreaterThan(1);
    const { container } = render(<MemoryRouter><CodeCards codes={[...bon, ...bonheur] as never} /></MemoryRouter>);
    const card = (store: string) => container.querySelector(`[data-gift-code-store="${store}"]`)!;
    const bw = card("Bon Wellness");
    expect([...bw.querySelectorAll(".gg-card-offer")].map((e) => e.textContent)).toEqual(["20% off"]);
    expect(bw.querySelectorAll("[data-gift-code-copy]")).toHaveLength(1);
    expect(bw.querySelector(".gg-card-actions")).toBeNull();
    // Bonheur: reading down the card, offer then its code, offer then its code.
    const items = [...card("Bonheur Jewelry").querySelectorAll(".gg-card-codes > li")];
    expect(items.length).toBe(bonheur.length);
    for (const li of items) {
      const offer = li.querySelector(".gg-card-offer")!.textContent!;
      const code = li.querySelector("[data-gift-code-copy]")!.getAttribute("data-gift-code-copy");
      expect(bonheur.find((c) => c.code === code)?.offer, `${offer} / ${code}`).toContain(offer.replace(/ \(.*$/, ""));
    }
  });
});

describe("/llms.txt names no removed page (audit 11-30 #102)", () => {
  it("no Black Friday or Small Business Saturday", () => {
    const txt = readFileSync("public/llms.txt", "utf8");
    expect(txt.length).toBeGreaterThan(500);
    expect(txt).toContain("[Deals and discount codes"); // the Cyber Monday page: Holiday Deals (owner 11-30), Deals once the season is over (owner 12-29)
    expect(txt).not.toMatch(/Black Friday|Small Business Saturday/);
    // The generator's own words too (its summary line is code, not read from the sitemap), and no Cyber Monday left.
    const built = buildLlmsTxt(readFileSync("public/sitemap.xml", "utf8"));
    expect(built).not.toMatch(/Black Friday|Small Business Saturday|Cyber Monday/);
  });
});

describe("the hub's 25 Days card and Cyber Monday row (audit 11-30 #107, #56)", () => {
  it("says when the giveaways start, then which day it is, and links the sponsors", async () => {
    const { giveawayDayLine } = await import("@/pages/info/giftGuides/GiftGuideLanding");
    expect(giveawayDayLine("2026-11-29")).toBe("Starts Dec 1");
    expect(giveawayDayLine("2026-11-30")).toBe("Starts tomorrow, Dec 1");
    expect(giveawayDayLine("2026-12-01")).toBe("Day 1 of 25");
    expect(giveawayDayLine("2026-12-25")).toBe("Day 25 of 25");
    expect(giveawayDayLine("2026-12-26")).toBeNull();
    const landing = blankComments(readFileSync("src/pages/info/giftGuides/GiftGuideLanding.tsx", "utf8"));
    // Fix queue 1203 Q3-11: the card moved to GiftGuideGiveawayCard.tsx; the landing draws it.
    expect(landing).toContain("<GiveawayCard day={giveawayDay} />");
    expect(blankComments(readFileSync("src/pages/info/giftGuides/GiftGuideGiveawayCard.tsx", "utf8"))).toContain('<Link to="/gift-guides/25-days-sponsors" className="gg-helpr-link" data-gift-giveaway-sponsors="">');
    // The Cyber Monday row shows through Cyber Monday only.
    expect(landing).toContain("const cyberMonday = cm && today <= cm.day ? cm : null;");
    expect(landing).toContain('className="gg-cm-row" data-gift-cm-row=""');
  });
});
