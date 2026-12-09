/**
 * The site's crawler-facing files are valid, and the doorway URLs people type
 * reach a real page.
 *
 * Measured live 2026-10-25: https://www.louisianahelpr.com/sitemap.xml failed
 * to parse (expat: "not well-formed", line 7 col 42) because its generated
 * header comment contained `--check`, and `--` is not allowed inside an XML
 * comment; /.well-known/security.txt served the app's HTML; the apex
 * louisianahelpr.com answered 307 (not permanent); /contact, /become-a-helpr,
 * /become-a-helper, /find-work and /work had no route (the app's Not Found).
 * RED on origin/main 8ca225a0e3: the sitemap, security.txt and redirect tests
 * fail.
 */
// @mutate scripts/generate-sitemap.mjs |     "     the generator's check mode in CI (an XML comment may not contain two hyphens in a row). -->", |     "     node scripts/generate-sitemap.mjs --check in CI. -->",
// @mutate scripts/generate-sitemap.mjs |       "       Add an entry to WEIGHTS in scripts/generate-sitemap.mjs to tune these. -->", |       "       Add an entry to WEIGHTS (scripts/generate-sitemap.mjs --check) to tune these. -->",
// @mutate vercel.json |       "destination": "https://www.louisianahelpr.com/:path",\n      "permanent": true | "destination": "https://www.louisianahelpr.com/:path",\n      "permanent": false
// @mutate vercel.json |       "source": "/contact", |       "source": "/contact-us",
// @mutate vercel.json |       "source": "/homes", |       "source": "/home-s",
// @mutate vercel.json |       "source": "/sponsorship", |       "source": "/sponsor-ship",
// @mutate vercel.json |       "source": "/gift-", |       "source": "/gift-x",
// @mutate vercel.json |       "source": "/giftguides", |       "source": "/gift-guides-x",
// @mutate vercel.json |       "source": "/gift-guide", |       "source": "/gift-:rest*",
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "../../scripts/generate-sitemap.mjs";

const ROOT = join(__dirname, "../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

function xmlErrors(xml: string): string | null {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const err = doc.getElementsByTagName("parsererror")[0];
  return err ? err.textContent : null;
}

describe("public/sitemap.xml", () => {
  it("is well-formed XML", () => {
    expect(xmlErrors(read("public/sitemap.xml"))).toBeNull();
  });

  it("has no `--` inside any comment (the generator's header included)", () => {
    const xml = read("public/sitemap.xml");
    const comments = [...xml.matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1]);
    expect(comments.length).toBeGreaterThan(0);
    expect(comments.filter((c) => c.includes("--"))).toEqual([]);
  });

  // The committed file alone cannot catch a generator that writes `--` again (the next run would publish it):
  // the lane-c-6 mutation of the generator survived when only public/sitemap.xml was read (lander 6, 2026-10-25).
  it("the generator's own output parses and no comment it writes holds `--` (both comments: header and unweighted)", () => {
    const xml = render(["/", "/about"], ["/about"]);
    const comments = [...xml.matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1]);
    expect(comments.length).toBeGreaterThan(1);
    expect(comments.filter((c) => c.includes("--"))).toEqual([]);
    expect(xmlErrors(xml)).toBeNull();
  });

  it("the parse check can fail (fixture)", () => {
    expect(xmlErrors('<?xml version="1.0"?>\n<!-- run --check -->\n<urlset/>')).not.toBeNull();
  });

  it("lists real pages (inventory floor)", () => {
    expect((read("public/sitemap.xml").match(/<loc>/g) ?? []).length).toBeGreaterThan(5);
  });
});

describe("public/.well-known/security.txt (RFC 9116)", () => {
  const field = (name: string) =>
    read("public/.well-known/security.txt").match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1]?.trim();

  it("names a contact", () => {
    expect(field("Contact")).toMatch(/^(mailto:|https:\/\/)/);
  });

  it("expires within a year and not within the next 30 days (renew it before then)", () => {
    const expires = Date.parse(field("Expires") ?? "");
    expect(Number.isNaN(expires)).toBe(false);
    const now = Date.now();
    expect(expires - now).toBeGreaterThan(30 * 86_400_000);
    expect(expires - now).toBeLessThanOrEqual(366 * 86_400_000);
  });
});

describe("vercel.json redirects", () => {
  const config = JSON.parse(read("vercel.json")) as {
    redirects: Array<{ source: string; destination: string; permanent?: boolean; has?: unknown[] }>;
  };

  it("the apex goes to www permanently (308, not 307)", () => {
    const apex = config.redirects.find((r) => r.destination.startsWith("https://www.louisianahelpr.com/"));
    expect(apex?.permanent).toBe(true);
  });

  it.each([
    ["/contact", "/support"],
    // prod error_logs 11-17: a sponsor typed /sponser (01:33 UTC) and her 25 Days sign-up never arrived; a truncated
    // gift-guides link landed on /gift- (12:14 UTC). Common misspellings and variants go to the real page.
    ["/sponser", "/sponsor"],
    ["/sponsors", "/sponsor"],
    ["/sponsorship", "/sponsor"],
    ["/sponser-form", "/sponsor"],
    ["/sponsorform", "/sponsor"],
    ["/gift-", "/gift-guides"],
    ["/gift", "/gift-guides"],
    ["/gifts", "/gift-guides"],
    ["/giftguide", "/gift-guides"],
    ["/gift-guide", "/gift-guides"],
    ["/giftguides", "/gift-guides"],
  ])("%s goes to %s", (source, destination) => {
    const r = config.redirects.find((x) => x.source === source);
    expect(r?.destination).toBe(destination);
    expect(r?.permanent).toBe(true);
  });

  // FTU-1530 (fix queue 1203): someone who typed "find work" sees real jobs first (/browse, readable signed out), and
  // /become-a-helpr says why sign-up is asking and lands on /browse after. Temporary (307), so browsers drop the old 308.
  it.each([
    ["/become-a-helpr", "/signup?redirect=%2Fbrowse&reason=work"],
    ["/become-a-helper", "/signup?redirect=%2Fbrowse&reason=work"],
    ["/find-work", "/browse"],
    ["/work", "/browse"],
  ])("FTU-1530: %s goes to %s (temporary)", (source, destination) => {
    const r = config.redirects.find((x) => x.source === source);
    expect(r?.destination).toBe(destination);
    expect(r?.permanent).toBe(false);
  });

  // The gift aliases are exact paths. /gift-card stays a 404 on purpose (owner Q194, see the App.tsx comment), so no
  // alias may be a pattern that could swallow it or any other /gift* address.
  it("the gift-guides aliases are exact paths and leave /gift-card alone", () => {
    const giftAliases = config.redirects.filter((x) => !x.has && x.destination === "/gift-guides");
    expect(giftAliases.length).toBeGreaterThan(5);
    // Owner 2026-11-29: the ended Small Business Saturday page's old addresses (/shop-small/..., its own sub-paths) land on
    // the landing too: literal paths, at most a "/:path*" after a slash, none of which can match /gift-card.
    for (const r of giftAliases) expect(r.source, `${r.source} must be a literal path`).toMatch(/^\/[a-z-]+(?:\/[a-z-]+)*(?:\/:path\*)?$/);
    expect(config.redirects.some((x) => x.source.startsWith("/gift-card"))).toBe(false);
  });

  // Owner's UI audit 11-09, F138: the section is called Homes everywhere (menu, dock, landing card), but its page is
  // /rentals, so a typed /homes was the Not Found page. Temporary (307), so a later /homes page is not stuck behind a
  // cached permanent redirect.
  // Lead 11-19: a bare /go (the short link people type from the gift-guide pins) was a 404. Temporary (307), so a later
  // /go page is not stuck behind a cached permanent redirect.
  it("/go goes to the gift guides (temporary)", () => {
    const r = config.redirects.find((x) => x.source === "/go");
    expect(r?.destination).toBe("/gift-guides");
    expect(r?.permanent).toBe(false);
  });

  it("/homes goes to the Homes section's page, /rentals (temporary)", () => {
    const r = config.redirects.find((x) => x.source === "/homes");
    expect(r?.destination).toBe("/rentals");
    expect(r?.permanent).toBe(false);
    const sections = read("src/components/sections/sectionsConfig.ts");
    expect(sections).toMatch(/key: "homes", label: "Homes", navLabel: "Homes", path: "\/rentals"/);
  });

  it("every doorway redirect lands on a real app route, and the table is not empty", () => {
    const app = read("src/App.tsx");
    const doorways = config.redirects.filter((x) => !x.has && x.destination.startsWith("/"));
    expect(doorways.length).toBeGreaterThan(15);
    for (const r of doorways) {
      // A destination under a parameter route (/gift-guides/healthcare under /gift-guides/:slug) is served too.
      const parent = r.destination.replace(/\/[^/]+$/, "/:slug");
      // FTU-1530: /become-a-helpr carries ?redirect=&reason= to /signup; the route is the path before the query.
      // FTU-0048: /about lands on /#about; a /#section destination is served by its path ("/"), same as "?".
      const path = r.destination.split(/[?#]/)[0];
      const served = app.includes(`path="${path}"`) || (r.destination.startsWith("/gift-guides/") && app.includes(`path="${parent}"`));
      expect(served, `${r.source} -> ${r.destination} has no App.tsx route`).toBe(true);
    }
  });

  it("no doorway redirect shadows a real app route", () => {
    const app = read("src/App.tsx");
    for (const r of config.redirects.filter((x) => !x.has)) {
      // Exec review E1 (12-7): an App.tsx <Navigate> to the SAME destination is the in-app twin of the
      // redirect (in-app links skip vercel.json), not a real page the redirect hides.
      if (app.includes(`path="${r.source}" element={<Navigate to="${r.destination}" replace />}`)) continue;
      expect(app.includes(`path="${r.source}"`), `${r.source} is also an App.tsx route`).toBe(false);
    }
  });
});
