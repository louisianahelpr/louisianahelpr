/**
 * Fix queue 12-03, packet Q5-42 (Declutter: Helpr add-ons, manager mode, moving sale).
 * Source-level checks, tagged with their finding ids. FTU-0183 was already fixed by DEC-391 / FTU-1304.
 *
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx | <Button asChild key={k} | <Link asChild key={k}
 * @mutate src/components/declutter/DeclutterHomeView.tsx | round={view === "browse" \|\| view === "free"} | round={view === "browse"}
 * @mutate src/components/declutter/DeclutterHomeView.tsx | home={view === "free" ? "/declutter?free=1" : "/declutter"} | home="/declutter"
 * @mutate src/components/declutter/DeclutterHomeView.tsx | {forSale != null && forSale >= 1 && <YourPageLink | {<YourPageLink
 * @mutate src/components/declutter/SellItForMe.tsx | const MAX_SHOPS = 3; | const MAX_SHOPS = 6;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "../helpers/blankNonCode";
import { en } from "@/lib/i18n/en";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const ADD = src("src/components/declutter/DeclutterAddHelpr.tsx");
const HOME = src("src/components/declutter/DeclutterHomeView.tsx");
const SIFM = src("src/components/declutter/SellItForMe.tsx");
const YP = src("src/components/profile/YourPageLink.tsx");
const E = en as Record<string, string>;

describe("Q5-42", () => {
  it("DEC-559 FTU-0994 FTU-1167: the Add a Helpr choices are the shared outline Button, not a hand-made class", () => {
    expect(ADD).toMatch(/<Button asChild key=\{k\} variant="outline" size="sm"/);
    expect(ADD).not.toMatch(/const btn\b/);
    expect(ADD).not.toMatch(/className=\{btn\}/);
  });
  it("FTU-0994 FTU-1167: the copy says it posts a job and you pick a Helpr, with no em dash and no 'Book'", () => {
    expect(ADD).toContain('t("ddw.add.moveBody3")');
    for (const k of ["ddw.add.moveBody3", "ddw.add.handBody3"]) {
      expect(E[k]).toMatch(/^Post a quick job\./);
      expect(E[k]).toMatch(/you pick one/);
      expect(E[k]).not.toMatch(/—|\bBook\b/);
    }
  });
  it("FTU-0722: on Free the search icon opens Browse with the Free filter", () => {
    expect(HOME).toContain('home={view === "free" ? "/declutter?free=1" : "/declutter"}');
  });
  it("FTU-1787 FTU-0183: the Free tab button is the round plus, and gives something away rather than selling", () => {
    expect(HOME).toContain('round={view === "browse" || view === "free"}');
    expect(HOME).toContain('label: t("decl.fv.giveAwayFab")');
  });
  it("FTU-1220: the public-profile line waits for a live listing and then says why it is there", () => {
    expect(HOME).toContain("{forSale != null && forSale >= 1 && <YourPageLink slim forSale={forSale} />}");
    expect(YP).toContain('t("yp.slimLeadN", { n: forSale })');
    expect(E["yp.slimLeadN"]).toBe("Your page shows all {n} things you sell");
  });
  it("DEC-567: the sell-it-for-me sheet lists at most 3 businesses, links to all of Shops, and only the tapped pill says Opening", () => {
    expect(SIFM).toContain("const MAX_SHOPS = 3;");
    expect(SIFM).toContain('to="/shops"');
    expect(SIFM).toContain("ask.isPending && ask.variables === s.id");
    expect(E["sf.sifm.seeAll"]).toBe("See all on Shops");
  });
});
