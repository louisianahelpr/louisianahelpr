/**
 * Declutter first-time-user audit 12-11 (~/.lh-shots/ftu-declutter-1211/findings.md), lane L7: browse, search, item
 * page and link-preview polish. The intro line (FTUD-221) is in firstLaunchPolish1203, buyer protection (FTUD-251) in
 * declutterItemPage, card alt (FTUD-284) in declutterUiAudit1109, the Wanted category filter (FTUD-246) in
 * declutterWantedReplies.
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |     const guestAlert = !member && q && canAlert ? | const guestAlert = false && canAlert ?
 * @mutate src/components/declutter/DeclutterHomeView.tsx | home={view === "free" ? "/declutter?free=1" : "/declutter"} | home="/declutter"
 * @mutate src/components/declutter/DeclutterBareIdRedirect.tsx |   if (LISTING_ID_RE.test(id)) return | if (false) return
 * @mutate vercel.json |       "source": "/declutter/item/:id([^/]+)", |       "source": "/declutter/item/:id([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})",
 * @mutate api/share.ts |   const extra = declutterExtraMeta(id, tab);\n  if (extra) return extra;\n |
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";
import { enDeclBrowse } from "@/lib/i18n/enDeclBrowse";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enSearch } from "@/lib/i18n/enSearch";
import { esSearch } from "@/lib/i18n/esSearch";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { GuestAlertLink } from "@/components/savedSearches/SaveSearchButton";
import { bareListingPath } from "@/components/declutter/DeclutterBareIdRedirect";
import { FREE_SEARCH_PATH } from "@/components/declutter/DeclutterFreeView";
import { browseStateFromParams, browseStateInParams } from "@/lib/declutter/browseFilters";

import { guestAlertHref } from "@/lib/declutter/guestAlert";

const read = (p: string) => readFileSync(resolve(p), "utf8");
const ITEM = "3f2a1b0c-1111-4222-8333-444455556666";

describe("FTUD-244: search alerts say 'Alert me', and a guest gets the offer", () => {
  it("the phone's short words are about an alert, in EN and ES", () => {
    expect(enSearch["srch.saveShort"]).toBe("Alert me");
    expect(enSearch["srch.savedShort"]).toBe("Alert on");
    expect(esSearch["srch.saveShort"]).toBe("Avisarme");
    expect(esSearch["srch.guestAlert"]).toBeTruthy();
  });

  it("a guest's alert link goes through sign-up and back to the same search", () => {
    render(<MemoryRouter><GuestAlertLink to={guestAlertHref(new URLSearchParams("q=chair"), null)} /></MemoryRouter>);
    const link = screen.getByRole("link", { name: "Get an alert when one is listed" });
    expect(link.getAttribute("href")).toBe(`/signup?reason=alert&redirect=${encodeURIComponent("/declutter?q=chair&alert=1")}`);
  });

  it("Browse shows it to guests under a search: in the empty state and in the end card", () => {
    const src = blankComments(read("src/components/declutter/DeclutterBrowseView.tsx"));
    expect(src).toContain("const guestAlert = !member && q && canAlert ? <GuestAlertLink");
    expect(src).toContain("guestAlert={guestAlert}"); // the empty state
    expect(blankComments(read("src/components/declutter/DeclutterBrowseEmpty.tsx"))).toContain("{guestAlert}");
    expect(src).toContain("{saveSearch(true)}{guestAlert}<WantedLink"); // the end card
  });
});

describe("FTUD-245: Free search keeps Free on", () => {
  it("the Free tab's search and its link open Browse with free=1, which reads as the Free filter", () => {
    expect(FREE_SEARCH_PATH).toBe("/declutter?free=1");
    expect(blankComments(read("src/components/declutter/DeclutterHomeView.tsx"))).toContain('home={view === "free" ? "/declutter?free=1" : "/declutter"}');
    expect(blankComments(read("src/components/declutter/DeclutterFreeView.tsx"))).toContain("<Link to={FREE_SEARCH_PATH}");
    const st = browseStateFromParams(new URLSearchParams("free=1"));
    expect(st.filters.freeOnly).toBe(true);
    // Typing a search keeps Free in the URL.
    expect(browseStateInParams(new URLSearchParams("free=1"), { ...st, query: "chair" }).get("free")).toBe("1");
    expect(enDeclBrowse["decl.fv.search"]).toBe("Search or filter free items");
    expect(esDeclutter["decl.fv.search"]).toBeTruthy();
  });
});

describe("FTUD-247 / FTUD-248: search and price words", () => {
  it("an empty search says what search looks at; the top price chip is 'Up to'", () => {
    expect(enDeclBrowse["decl.emptyBody.search"]).toBe("Search looks at item names and descriptions. Try another word.");
    expect(esDeclutter["decl.emptyBody.search"]).toMatch(/nombres y las descripciones/);
    expect(enDeclBrowse["decl.price.under"]).toBe("Up to ${max}");
    expect(esDeclutter["decl.price.under"]).toBe("Hasta ${max}");
  });
});

describe("FTUD-250 / SELL-12: a new seller says so once, no ID claim", () => {
  it("the checks row alone says the email is checked, and there is no stale 'ID checked' note", () => {
    // SELL-12 (12-26): "New seller · Email confirmed" sat two lines over "Email checked".
    expect(read("src/components/declutter/DeclutterSellerCard.tsx")).not.toContain("ip.emailConfirmed");
    expect(read("src/components/declutter/DeclutterSellerCard.tsx")).toContain("<SellerChecksRow sellerId={sellerId} />");
    expect(enItemPage["ip.check.email" as keyof typeof enItemPage] ?? "Email checked").toBe("Email checked");
    expect(read("src/components/declutter/DeclutterItemView.tsx")).not.toMatch(/ID checked/);
  });
});

describe("FTUD-252: full screen opens a phone-size copy", () => {
  it("the gallery hands the viewer 1080-wide copies, and the originals as fallbacks", () => {
    const src = blankComments(read("src/components/declutter/DeclutterGallery.tsx"));
    expect(src).toContain("photos={urls.map((u) => pagePhotoUrl(u, 1080) ?? u)} fallbacks={urls}");
    expect(blankComments(read("src/components/dashboard/PhotoLightbox.tsx")).match(/onError=\{swapToOriginal\(/g)?.length).toBe(3);
  });
});

describe("FTUD-286: /declutter/<listing id> opens the item", () => {
  it("a listing id redirects to /declutter/item/<id>; anything else stays Not Found", () => {
    expect(bareListingPath(`/declutter/${ITEM}`)).toBe(`/declutter/item/${ITEM}`);
    expect(bareListingPath(`/declutter/${ITEM}/`)).toBe(`/declutter/item/${ITEM}`);
    expect(bareListingPath("/declutter/settingz")).toBeNull();
    expect(bareListingPath(`/declutter/item/${ITEM}`)).toBeNull();
    // The Not Found route asks it first and redirects, keeping the query and hash.
    expect(blankComments(read("src/pages/info/NotFound.tsx"))).toContain("return to ? <Navigate to={`${to}${search}${hash}`} replace /> : <NotFound />;");
  });
  it("the web redirects it too, before the app loads; in the app the Not Found route catches it", () => {
    const v = JSON.parse(read("vercel.json")) as { redirects: { source: string; destination: string; permanent: boolean }[] };
    const r = v.redirects.find((x) => x.destination === "/declutter/item/:id");
    expect(r?.source.startsWith("/declutter/:id([0-9a-fA-F]{8}-")).toBe(true);
    expect(blankComments(read("src/App.tsx"))).toContain('<Route path="*" element={<RouteErrorBoundary>{routeEl(<NotFound />)}</RouteErrorBoundary>} />');
  });
});

describe("FTUD-290 / FTUD-293: Declutter link previews (api/share.ts + vercel.json)", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  beforeAll(async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubGlobal("fetch", async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }));
    ensureOgShellSnapshot(resolve("."));
    const sharePath = ["..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const html = async (q: string) => (await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?${q}`))).text();

  it("/declutter/sell previews as selling, not the homepage; not indexed", async () => {
    const h = await html("_og=page&_id=declutter/sell");
    expect(h).toContain('<meta property="og:title" content="Sell your used things on Louisiana Helpr"');
    expect(h).toContain("Sellers pay no fees.");
    expect(h).toContain('<meta name="robots" content="noindex, follow"');
    expect(h).toContain("/og-declutter.png?v=1");
    // Canonical to Declutter's sitemap URL; the card and the app banner stay the sell form's own.
    expect(h).toContain('<link rel="canonical" href="https://www.louisianahelpr.com/declutter">');
    expect(h).toContain('<meta property="og:url" content="https://www.louisianahelpr.com/declutter/sell"');
    expect(h).toContain("app-argument=helpr:///declutter/sell");
  });

  it("/declutter?tab=free previews as free stuff, never 'for sale'", async () => {
    const h = await html("_og=page&_id=declutter&tab=free");
    expect(h).toContain('<meta property="og:title" content="Free stuff from Louisiana neighbors"');
    expect(h).not.toMatch(/og:description" content="[^"]*for sale/);
  });

  it("vercel.json sends /declutter/sell and ANY item id (a broken one too) to the preview, before the SPA", () => {
    const v = JSON.parse(read("vercel.json")) as { rewrites: { source: string; destination: string }[] };
    const spa = v.rewrites.findIndex((r) => r.destination === "/index.html");
    const sell = v.rewrites.findIndex((r) => r.source === "/declutter/sell" && r.destination.startsWith("/api/share"));
    const item = v.rewrites.findIndex((r) => r.destination === "/api/share?_og=declutter&_id=:id");
    expect(sell).toBeGreaterThan(-1);
    expect(sell).toBeLessThan(spa);
    expect(item).toBeLessThan(spa);
    expect(v.rewrites[item].source).toBe("/declutter/item/:id([^/]+)");
  });

  it("a broken item id gets the 'isn't available' preview", async () => {
    expect(await html("_og=declutter&_id=not-a-real-id")).toContain("This item isn&#39;t available");
  });
});
