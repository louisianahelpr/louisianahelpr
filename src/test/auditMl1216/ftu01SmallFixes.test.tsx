/**
 * Audit 12-16 lane ftu-01, small landing/public fixes.
 *
 * FTU-0064: /25days "Explore the site" opens the site in the same tab (no second tab to lose the way back from).
 * FTU-0067: the WebApplication JSON-LD is in index.html's static head; the sitemap lists the guest-open /helprs
 * directory (ProtectedRoute allowGuest) and keeps the guest forms and search out.
 *
 * @mutate src/components/sponsor/Sections.tsx | <Link className="lh25-btn lh25-btn-outline" to="/" data-lh25-explore-site="" | <Link className="lh25-btn lh25-btn-outline" to="https://www.louisianahelpr.com" target="_blank" data-lh25-explore-site=""
 * @mutate scripts/generate-sitemap.mjs |  && !/<ProtectedRoute\b[^>]*\ballowGuest\b/.test(r.element) |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "../helpers/blankNonCode";
import { classify, parseRoutes } from "../../../scripts/generate-sitemap.mjs";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("FTU-0064 25 Days and the site", () => {
  it("Explore the site is a same-tab link to /", () => {
    const src = code("src/components/sponsor/Sections.tsx");
    expect(src).toMatch(/<Link className="lh25-btn lh25-btn-outline" to="\/" data-lh25-explore-site=""[^>]*>/);
    expect(src).not.toMatch(/<ExternalButton href=\{C\.links\.website\}/);
  });
});

describe("FTU-0067 crawlers without JavaScript", () => {
  it("index.html carries the WebApplication JSON-LD statically", () => {
    const html = readFileSync("index.html", "utf8");
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    expect(blocks.some((b) => b["@type"] === "WebApplication" && b.url === "https://www.louisianahelpr.com")).toBe(true);
  });

  it("the sitemap lists /helprs and leaves the guest forms and search out", () => {
    const { included } = classify(parseRoutes(readFileSync("src/App.tsx", "utf8"))) as { included: string[] };
    expect(included).toContain("/helprs");
    for (const p of ["/post-job", "/declutter/sell", "/search"]) expect(included, p).not.toContain(p);
    expect(readFileSync("public/sitemap.xml", "utf8")).toContain("<loc>https://www.louisianahelpr.com/helprs</loc>");
  });
});
