// No other company's name in anything a visitor or member reads (owner,
// 2026-10-20, of the landing page's "Instead of Thumbtack, TaskRabbit or a
// Facebook group" lines: "i dont want those companies coming for me").
//
// Walks the TypeScript AST of every tracked non-test source file under src/ and
// checks only STRING CONTENT (string literals, template text, JSX text), the
// same scope as helprNotHelperInCopy.test.ts: comments and identifiers never
// reach a screen. index.html and public/*.html are read as plain text minus
// their comments, since their meta tags and JSON-LD are what search engines and
// link previews show.
//
// Facebook and Instagram are NOT on the list: they are our own channels
// (footer links, the admin social-post console). "Marketplace" alone is a
// generic word; "Facebook Marketplace" is listed.
//
// @mutate src/components/landing/SectionsShowcase.tsx |   jobs: "Hire a Helpr, a local neighbor who takes on everyday jobs like yard work, moving and errands, or become one and earn nearby. Your payment is held until the work is done.", |   jobs: "Hire local help, like on Thumbtack.",
// @mutate src/data/sampleJobs.ts |     title: "Assemble a flat-pack dresser", |     title: "Assemble an IKEA dresser",
// @mutate index.html | "areaServed": { "@type": "State", "name": "Louisiana" }, | "areaServed": { "@type": "State", "name": "Louisiana" }, "description": "Like Craigslist",
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { readdirSync as readdirDisk, trackedFiles } from "./helpers/trackedFiles";

const ROOT = path.resolve(__dirname, "../..");

const COMPETITORS = [
  "Thumbtack", "TaskRabbit", "Craigslist", "OfferUp", "Mercari", "Zillow",
  "Apartments.com", "Nextdoor", "Etsy", "Angi", "Angie's List", "Care.com",
  "Rover", "Facebook Marketplace", "Poshmark", "Trulia", "Redfin",
  // Retailers too (spec v2 rule 7, 2026-10-21: a post-a-job template said "Assemble an IKEA dresser").
  "IKEA", "Wayfair", "Home Depot", "Lowe's", "Walmart",
  // Not Amazon: the materials guide links to it through the owner's Amazon Associates account (src/lib/materialsGuide.ts).
];
const PATTERN = new RegExp(
  `(^|[^A-Za-z0-9])(${COMPETITORS.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![A-Za-z0-9])`,
  "i",
);

export function competitorIn(text: string): string | null {
  const m = PATTERN.exec(text);
  return m ? m[2] : null;
}

function stringHits(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: string[] = [];
  const visit = (node: ts.Node) => {
    let text: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) text = node.text;
    else if (ts.isJsxText(node)) text = node.text;
    if (text) {
      const name = competitorIn(text);
      if (name) hits.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} "${name}" in ${JSON.stringify(text.trim().slice(0, 80))}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/**
 * Where a retailer is named as a place the visitor shops, not a rival: the gift guides' "By store" directory (owner
 * 11-18, gift-guide store mix: a Walmart guide of trending Louisiana items, links through the owner's own affiliate
 * accounts). Exact both ways: each entry must still name a listed retailer.
 */
const STORE_DIRECTORY: Record<string, string> = {
  "src/content/giftGuideIndex.ts": "the gift guides' By store directory (Walmart, Wayfair guides)",
  "src/content/giftGuideCoverSlugs.ts": "generated: the slugs of gift guides with a cover file, including the By store guides store-walmart and store-wayfair",
  "src/content/giftGuidePicks.ts": "the gift guides' researched store pages and their sales (generated: every store we hold an affiliate link for)",
  "src/content/giftGuides.ts": "the /gift-guides landing's By store card line (\"Target, Walmart & more\", calm landing 2026-11-20): the same By store directory",
  "src/content/giftGuidesEs.ts": "the Spanish twin of that By store card line (\"Target, Walmart y más\", round 2 12-01): the same By store directory",
};

const isSource = (f: string) =>
  /\.(ts|tsx)$/.test(f) && !/\.(test|spec)\.(ts|tsx)$/.test(f) && !f.endsWith(".d.ts") && !/\/(test|__tests__|tests)\//.test(f);

describe("no competitor names in user-facing copy", () => {
  it("the matcher catches the original landing lines and spares our own channels", () => {
    expect(competitorIn("Instead of Thumbtack, TaskRabbit or a Facebook group")).toBe("Thumbtack");
    expect(competitorIn("Instead of Marketplace, OfferUp or Craigslist")).toBe("OfferUp");
    expect(competitorIn("Instead of Zillow or Apartments.com")).toBe("Zillow");
    expect(competitorIn("Follow us on Instagram")).toBeNull();
    expect(competitorIn("Follow us on Facebook")).toBeNull();
    expect(competitorIn("Louisiana's local job marketplace")).toBeNull();
    expect(competitorIn("rovers")).toBeNull();
  });

  it("no src/ string literal or JSX text names a competitor", () => {
    const files = trackedFiles("src").filter(isSource);
    expect(files.length).toBeGreaterThan(100);
    const hits = files.filter((f) => !(f in STORE_DIRECTORY)).flatMap((f) => stringHits(f, readFileSync(path.join(ROOT, f), "utf8")));
    expect(hits).toEqual([]);
    for (const f of Object.keys(STORE_DIRECTORY)) {
      expect(stringHits(f, readFileSync(path.join(ROOT, f), "utf8")).length, `${f} names no retailer now: drop it from STORE_DIRECTORY`).toBeGreaterThan(0);
    }
  });

  it("index.html and public/*.html name no competitor", () => {
    // public/ is outside src/, so trackedFiles' readdirSync passes through to the real listing (Q1142 guard).
    const pages = ["index.html", ...readdirDisk(path.join(ROOT, "public")).filter((f) => f.endsWith(".html")).map((f) => `public/${f}`)];
    const hits = pages.flatMap((f) => {
      const text = readFileSync(path.join(ROOT, f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
      const name = competitorIn(text);
      return name ? [`${f}: "${name}"`] : [];
    });
    expect(hits).toEqual([]);
  });
});
