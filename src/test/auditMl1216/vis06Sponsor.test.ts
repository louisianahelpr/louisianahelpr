/**
 * Audit 12-16 lane vis-06: /25days and /sponsor copy and layout (V-573, V-574, V-578, V-580, V-587, V-592).
 * @mutate src/lib/sponsor/prizeText.ts | .replace(/~\s*(?=\d)/g, "") |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sponsorPage as C } from "@/content/sponsorPage";
import { publicPartners } from "@/components/sponsor/Sections";
import { prizeForEntrant } from "@/lib/sponsor/prizeText";

const read = (p: string) => readFileSync(p, "utf8");

describe("vis-06 /25days + /sponsor", () => {
  it("V-578: the hero says businesses and brands", () => {
    expect(C.entrant.subhead).toContain("Louisiana businesses and brands are giving away gifts");
  });

  it("V-573 / V-574: the entry button is short, says Facebook only, and the hero buttons are sentence case", () => {
    expect(C.entrant.enterCta).toBe("Entry details on Facebook");
    expect(C.entrant.enterCta).not.toMatch(/page|post/i);
    expect(read("src/pages/sponsor/sponsor.css")).toMatch(/\.lh25 \.lh25-hero-ctas \.lh25-btn \{ text-transform: none;/);
  });

  it("V-587: the tracker's notes ('per winner', '~12') drop from the public prize line", () => {
    expect(prizeForEntrant("TABASCO", "1 TABASCO hot sauce per winner")).toBe("1 TABASCO hot sauce");
    expect(prizeForEntrant("Everyday Dose", "Coffee+ 15-serving + ~12 Matcha+ samples")).toBe("Coffee+ 15-serving + 12 Matcha+ samples");
    expect(prizeForEntrant("GentleStyle", "GentleStyle Brush")).toBe("Brush");
    const all = publicPartners().flatMap((p) => p.prizes);
    expect(all.length).toBeGreaterThan(131);
    expect(all.filter((x) => /per winner|~\d/i.test(x))).toEqual([]);
  });

  it("V-580: the footer separators can hide on a phone", () => {
    const src = read("src/components/sponsor/Sections.tsx");
    expect(src).toContain('<span className="lh25-footer-sep" aria-hidden="true"> | </span>');
    expect(src).not.toMatch(/<\/strong> \| </);
    expect(read("src/pages/sponsor/sponsor.css")).toMatch(/\.lh25-footer-sep \{ display: none; \}/);
  });

  it("V-592: no 'will call' jargon", () => {
    const pickup = C.claim.form.delivery.options.find((o) => o.value === "pickup");
    expect(pickup?.label).toBe("Winner picks it up from you");
    expect(JSON.stringify(C)).not.toMatch(/will call/i);
  });
});
