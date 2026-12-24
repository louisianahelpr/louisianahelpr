/**
 * FTU-1535 (first-time user audit 12-3): Help search, run with the real rule (helpSearchTerms + filterFaqSections)
 * over the real Help text: "verify", "background check", "scam", "contact", "guarantee" find answers; "id" no longer
 * matches "paid" or "inside"; Spanish works with ¿ and accents.
 * @mutate src/pages/info/helpCenter/helpSearchWords.ts | .normalize("NFD") |
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { setHelpIdOn } from "@/pages/info/helpCenter/helpIdViewer";
import { helpSearchFold, helpSearchHas, helpSearchTerms } from "@/pages/info/helpCenter/helpSearchWords";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const { filterFaqSections } = await import("@/pages/info/HelpCenter");

const hits = (sections: Parameters<typeof filterFaqSections>[0], q: string) => filterFaqSections(sections, q).flatMap((s) => s.items.map((i) => i.q));

describe("FTU-1535: Help search finds what a first-timer types", () => {
  it("verify, background check, scam, contact and guarantee each find answers (ID check on)", () => {
    setHelpIdOn(true);
    for (const q of ["verify", "background check", "scam", "contact", "guarantee"]) expect(hits(FAQ_SECTIONS, q).length, q).toBeGreaterThan(0);
    setHelpIdOn(false);
  });

  it("matches at the start of a word: 'id' does not find 'paid' or 'inside'", () => {
    expect(helpSearchHas(helpSearchFold("You're paid inside 3 days"), "id")).toBe(false);
    expect(helpSearchHas(helpSearchFold("We check your ID once"), "id")).toBe(true);
    expect(helpSearchHas(helpSearchFold("Verification with Stripe"), "verif")).toBe(true);
  });

  it("folds accents and drops ¿ ¡ and Spanish filler", () => {
    expect(helpSearchTerms("¿cuánto cuesta?")).toEqual([["cuesta"]]);
    expect(helpSearchTerms("¿Cómo cancelo el trabajo?")).toEqual([["cancelo"], ["trabajo"]]);
    expect(hits(FAQ_SECTIONS_ES, "¿cancelación?").length).toBeGreaterThan(0);
    expect(hits(FAQ_SECTIONS_ES, "cancelacion")).toEqual(hits(FAQ_SECTIONS_ES, "cancelación"));
  });

  it("the no-match box has a real Contact support button", () => {
    const src = readFileSync("src/pages/info/HelpCenter.tsx", "utf8");
    const box = src.slice(src.indexOf("data-help-no-match"), src.indexOf("data-help-no-match") + 900);
    expect(box).toMatch(/<Link to="\/support" data-help-no-match-support="">/);
  });
});
