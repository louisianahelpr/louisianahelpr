import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { newSlugFor } from "@/content/giftGuideCatalog";
import { isLiveGuide } from "@/content/giftGuideLive.mjs";
import { printablesRedirect } from "@/content/printables";

/**
 * UI sweep 46792542375 (2026-12-01, red on every run since 11-30): the empty-state sweep's ROUTE_BOUNCE check failed on
 * three rows whose redirects are right. /gift-guides/mom forwards to /gift-guides/her (owner 11-21: only Her, Him and
 * Kids are live), /gift-guides/printables forwards to Gift tags (owner 11-21: each kind its own page), and
 * /admin?view=sponsors forwards to /admin/sponsors, which the sweep asked the catalog about by the bare path "/admin".
 * Each catalog row is read against the page's own forwarding code here, so the next retired guide fails in seconds
 * in vitest and not hours later in the nightly sweep.
 */
// @mutate e2e/happy-path/auditRoutes.ts | { name: "gift-guide", url: "/gift-guides/her" }, | { name: "gift-guide", url: "/gift-guides/mom" },
// @mutate e2e/happy-path/auditRoutes.ts | url: "/gift-guides/printables", redirectsTo: "/gift-guides/printables/gift-tags" }, | url: "/gift-guides/printables" },
// @mutate e2e/happy-path/empty-state-sweep.spec.ts | const allowedLanding = expectedLandingFor(meta.url) ?? expectedLandingFor(requestedPath); | const allowedLanding = expectedLandingFor(requestedPath);
const app = blankComments(readFileSync("src/App.tsx", "utf8"));
const sweep = blankComments(readFileSync("e2e/happy-path/empty-state-sweep.spec.ts", "utf8"));
// Read as text: importing auditRoutes.ts pulls the mocked happy-path fixtures into the app's type project.
const catalog = blankComments(readFileSync("e2e/happy-path/auditRoutes.ts", "utf8"));

const routePaths = new Set([...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]));
const rows = [...catalog.matchAll(/\{ name: "([^"]+)", url: "([^"]+)"(?:, redirectsTo: "([^"]+)")?/g)]
  .map((m) => ({ name: m[1], url: m[2], redirectsTo: m[3] as string | undefined }));

describe("the empty-state sweep's catalog rows land where the pages send them", () => {
  it("every row that opens one guide by its slug names a live guide, not a forwarded one", () => {
    // /gift-guides/<slug> rows: one path part under /gift-guides that is not a route of its own (planner, swipe ...).
    const guideRows = rows.filter((r) => /^\/gift-guides\/[a-z0-9-]+$/.test(r.url) && !routePaths.has(r.url));
    expect(guideRows.length).toBeGreaterThan(0);
    expect(routePaths.has("/gift-guides/:slug")).toBe(true);
    const forwarded = guideRows
      .map((r) => ({ ...r, slug: r.url.split("/")[2] }))
      // newSlugFor answers a live guide with its own slug, a moved one with its new slug, and null for no such guide.
      .filter((r) => !isLiveGuide(r.slug) || (newSlugFor(r.slug) ?? r.slug) !== r.slug)
      .map((r) => `${r.name} @ ${r.url} forwards to /gift-guides/${newSlugFor(r.slug) ?? ""}`);
    expect(forwarded).toEqual([]);
  });

  it("the old printables address is declared an alias of the page it forwards to", () => {
    expect(routePaths.has("/gift-guides/printables")).toBe(true);
    const row = rows.find((r) => r.url === "/gift-guides/printables");
    expect(row, "the /gift-guides/printables catalog row").toBeTruthy();
    expect(row?.redirectsTo).toBe(printablesRedirect(""));
    // The page it lands on has a row of its own, so the forward leaves no screen unswept.
    expect(rows.some((r) => r.url === printablesRedirect("") && !r.redirectsTo)).toBe(true);
  });

  it("the sweep asks the catalog by the full URL before the bare path", () => {
    // /admin?view=sponsors carries its alias in the query; the bare path "/admin" is a different, real screen.
    expect(catalog).toContain(`...(view === "sponsors" ? { redirectsTo: "/admin/sponsors" } : {}),`);
    expect(sweep).toMatch(/const allowedLanding = expectedLandingFor\(meta\.url\) \?\? expectedLandingFor\(requestedPath\);/);
  });
});
