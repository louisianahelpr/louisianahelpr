// @mutate src/content/sponsorPage.ts | brand: "Active Beauty", prize: "Active Beauty gift" | brand: "Active Beauty", prize: "B.Skin Tight marine collagen + electrolyte drink"
// @mutate src/content/sponsorPage.ts | showAll: "Show all {n} sponsors" | showAll: "Show all {n} partners"
// @mutate src/pages/sponsor/sponsor.css | overflow-wrap: anywhere; display: inline-flex; align-items: center; min-height: 44px; } | overflow-wrap: anywhere; display: inline-flex; align-items: center; min-height: 26px; }
// @mutate src/pages/sponsor/sponsor.css | .lh25-business-ask a { color: var(--ox); font-weight: 700; white-space: nowrap; } | .lh25-business-ask a { color: var(--ox); font-weight: 700; }
// @mutate src/pages/sponsor/sponsor.css | margin: 40px auto 8px; padding: 0 16px; | margin: 40px auto 8px;
// @mutate src/pages/sponsor/sponsor.css | .lh25-business-ask a { display: inline-flex; align-items: center; min-height: 44px; } | .lh25-business-ask a { display: inline; }
// @mutate src/pages/sponsor/sponsor.css | .lh25-footer-brand a { display: inline-flex; align-items: center; min-height: 44px; } | .lh25-footer-brand a { min-height: 19px; }
/**
 * Guides polish audit 1122 #24: /25days calls them sponsors everywhere (the button said "partners"), the "Become a
 * sponsor ->" line keeps its arrow with its words and 16px from the screen edge, and a sponsor name that links is a
 * 44px tap target.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankCssComments } from "./helpers/blankNonCode";

const css = readFileSync("src/pages/sponsor/sponsor.css", "utf8");
const copy = readFileSync("src/content/sponsorPage.ts", "utf8");

describe("/25days words and tap targets (audit 1122 #24)", () => {
  it("the show-all button says sponsors", () => {
    expect(copy).toContain('showAll: "Show all {n} sponsors"');
  });
  it("the become-a-sponsor line has 16px side space and its arrow stays with its words", () => {
    expect(css).toMatch(/\.lh25-business-ask \{[^}]*padding: 0 16px;/);
    expect(css).toMatch(/\.lh25-business-ask a \{[^}]*white-space: nowrap;/);
  });
  it("Active Beauty's prize is the tracker's, never a product they did not confirm (readiness 12-1)", () => {
    expect(copy).toContain('brand: "Active Beauty", prize: "Active Beauty gift"');
    expect(copy).not.toContain("B.Skin Tight");
  });
  it("#79 (12-02): Become a sponsor and the footer website/email links are 44px tap targets", () => {
    const live = blankCssComments(css);
    for (const sel of [".lh25-business-ask a", ".lh25-footer-brand a"]) {
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rules = [...live.matchAll(new RegExp(`(?<=^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, "g"))].map((m) => m[1]);
      expect(rules.length, sel).toBeGreaterThan(0);
      const body = rules.join(";");
      expect(body, sel).toMatch(/display:\s*inline-flex/);
      expect(body, sel).toMatch(/align-items:\s*center/);
      expect(body, sel).toMatch(/min-height:\s*44px/);
    }
  });
  it("a linked sponsor name is 44px tall", () => {
    // V-571, V-585 (audit 12-3): every name, linked or not, shares the one 44px box (the a picks it up from the class).
    expect(css).toMatch(/\n\.lh25-lineup-brand \{[^}]*min-height: 44px;/);
  });
});
