import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

/**
 * Q1816 ui-sweep (run 46016110673, 2026-11-27): the overlay sweep's ROUTE_BOUNCE check failed on two redirects that
 * are right: /browse sends a member to /jobs?tab=browse (App.tsx MarketingRedirect, since App audit 11-23 H1), and
 * /admin?view=sponsors forwards to /admin/sponsors (Admin.tsx). The sweep still expected /browse -> /home and only
 * asked the catalog for the bare path "/admin". Each expected landing is read against the router's own source here.
 */
// @mutate e2e/happy-path/overlay-sweep.spec.ts |   "/browse": "/jobs?tab=browse", |   "/browse": "/home",
// @mutate e2e/happy-path/auditRoutes.ts |     ...(view === "sponsors" ? { redirectsTo: "/admin/sponsors" } : {}), |
// @mutate e2e/happy-path/overlay-sweep.spec.ts | const allowed = expectedLandingFor(route) ?? expectedLandingFor(requestedPath); | const allowed = expectedLandingFor(requestedPath);
const app = blankComments(readFileSync("src/App.tsx", "utf8"));
const admin = blankComments(readFileSync("src/pages/admin/Admin.tsx", "utf8"));
const sweep = blankComments(readFileSync("e2e/happy-path/overlay-sweep.spec.ts", "utf8"));
const catalog = blankComments(readFileSync("e2e/happy-path/auditRoutes.ts", "utf8"));

describe("the overlay sweep's expected landings are the router's", () => {
  it("/browse lands where App.tsx's MarketingRedirect sends a member", () => {
    const to = /<Route path="\/browse"[^\n]*?MarketingRedirect to="([^"]+)"/.exec(app)?.[1];
    expect(to, "App.tsx /browse MarketingRedirect").toBeTruthy();
    expect(sweep).toContain(`"/browse": "${to}",`);
  });
  it("/admin?view=sponsors lands where Admin.tsx forwards it, and the sweep asks by the full URL", () => {
    const to = /case "sponsors": return <Navigate to="([^"]+)"/.exec(admin)?.[1];
    expect(to, "Admin.tsx sponsors Navigate").toBeTruthy();
    // Read as text: importing auditRoutes.ts pulls the mocked happy-path fixtures into the app's type project.
    expect(catalog).toContain(`...(view === "sponsors" ? { redirectsTo: "${to}" } : {}),`);
    expect(sweep).toMatch(/const allowed = expectedLandingFor\(route\) \?\? expectedLandingFor\(requestedPath\);/);
  });
});
