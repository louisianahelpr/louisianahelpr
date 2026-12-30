import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { ensureOgShellSnapshot } from "@/test/helpers/ogShellSnapshot";

/**
 * Exec review 12-07 E2: on the live site (headless Chromium, cold load, no throttling) /fees, /safety, /support,
 * /helprs and the Not Found page drew RouteSuspenseFallback, an empty box, so the screen was solid white for 0.13-1.45 s
 * before the page. Nothing in the entry started their chunk, so it waited for App.tsx to run and render the route.
 * Now the entry starts each one beside the app (routePreload.ts PATH_PAGE_PATH, pathPageRoute.ts) and App.tsx takes the
 * module at once (COLD_ROUTE_PAGES; src/lib/lazyWithPreload.test.tsx). The Not Found page has no path to match, so
 * api/share.ts marks an unknown address's #root with data-lh-404.
 *
 * @mutate src/boot/routePreload.ts | \|holidays\|fees\|safety\|support\|helprs\|shops\|search\|u\/[^/]+)$/i; | \|holidays)$/i;
 * SPQ-02 (2026-12-30): /search, with its gate, and every /u/<handle>.
 * @mutate src/boot/pathPageRoute.ts | } else if (path === "/search") { | } else if (path === "/searchx") {
 * @mutate src/boot/pathPageRoute.ts | } else if (path.startsWith("/u/")) { | } else if (path.startsWith("/ux/")) {
 * @mutate src/boot/routePreload.ts | PATH_PAGE_PATH.test(path) \|\| document.querySelector("#root[data-lh-404]") ? | PATH_PAGE_PATH.test(path) ?
 * @mutate src/boot/pathPageRoute.ts | } else if (path === "/fees") { | } else if (path === "/feesx") {
 * @mutate src/boot/pathPageRoute.ts | } else if (path === "/safety") { | } else if (path === "/safetyx") {
 * @mutate src/boot/pathPageRoute.ts | } else if (path === "/support") { | } else if (path === "/supportx") {
 * @mutate src/boot/pathPageRoute.ts | } else if (path === "/helprs") { | } else if (path === "/helprsx") {
 * UI-01 (audit 12-25): /shops too, and a guest's /post-job (its page has been open to guests since 11-20).
 * @mutate src/boot/pathPageRoute.ts | } else if (path === "/shops") { | } else if (path === "/shopsx") {
 * @mutate src/boot/routePreload.ts |     guest: [postJobRoute, protectedRoute], |     guest: [protectedRoute],
 * @mutate src/boot/pathPageRoute.ts | } else if (document.querySelector("#root[data-lh-404]")) { | } else if (document.querySelector("#root[data-lh-404x]")) {
 * @mutate api/share.ts | return unknownAddress ? page.replace(/<div id="root"/, '<div id="root" data-lh-404=""') : page; | return page;
 * @mutate api/share.ts | return respond(notFoundPage(notFoundBody(), true), undefined, 404); | return respond(notFoundPage(notFoundBody()), undefined, 404);
 */

const loaded: string[] = [];
const PAGES = [
  ["@/pages/info/Fees", "Fees"],
  ["@/pages/info/Safety", "Safety"],
  ["@/pages/info/Support", "Support"],
  ["@/pages/helprs/FindHelprs", "FindHelprs"],
  ["@/components/ProtectedRoute", "ProtectedRoute"],
  ["@/components/shops/ShopsGuestRoute", "ShopsGuestRoute"],
  ["@/pages/post-job/PostJob", "PostJob"],
  ["@/pages/info/NotFound", "NotFound"],
  ["@/pages/info/Legal", "Legal"],
  ["@/pages/search/SearchPage", "SearchPage"],
  ["@/pages/u/PublicProfilePage", "PublicProfilePage"],
] as const;
// doMock per test (not vi.mock): after resetModules each test's import must run the factory again.
beforeEach(() => {
  vi.doMock("@/boot/publicProfileRead", () => ({ startPublicProfileRead: () => undefined })); // its own test: publicProfileRead.test.ts
  for (const [path, name] of PAGES) {
    vi.doMock(path, () => {
      loaded.push(name);
      return { default: () => null };
    });
  }
});

afterEach(() => {
  localStorage.clear();
  loaded.length = 0;
  vi.resetModules();
  window.history.replaceState(null, "", "/");
  document.getElementById("root")?.remove();
});

/** The entry starts pathPageRoute's chunk and that module starts the page: wait for both imports. */
const settle = () => vi.dynamicImportSettled();

async function open(path: string, opts: { signedIn?: boolean; unknown?: boolean } = {}) {
  if (opts.signedIn) localStorage.setItem("sb-test-auth-token", "{}");
  const root = document.createElement("div");
  root.id = "root";
  if (opts.unknown) root.setAttribute("data-lh-404", "");
  document.body.appendChild(root);
  window.history.replaceState(null, "", path);
  const { preloadEntryRoute } = await import("./routePreload");
  preloadEntryRoute(path);
  await settle();
}

describe("E2: a cold public page starts its own chunk on the first network round", () => {
  it.each([
    ["/fees", ["Fees"]],
    ["/fees/", ["Fees"]],
    ["/safety", ["Safety"]],
    ["/support", ["Support"]],
    ["/helprs", ["ProtectedRoute", "FindHelprs"]],
    ["/shops", ["ShopsGuestRoute"]],
    ["/search", ["ProtectedRoute", "SearchPage"]],
    ["/u/pat-b", ["PublicProfilePage"]],
  ])("a guest on %s starts %j, and only it", async (path, pages) => {
    await open(path);
    expect(loaded).toEqual(pages);
  });

  it("a guest on /post-job starts the page they can already use, with its gate", async () => {
    await open("/post-job");
    expect([...loaded].sort()).toEqual(["PostJob", "ProtectedRoute"]);
  });

  it("a signed-in member on /support starts it too", async () => {
    await open("/support", { signedIn: true });
    expect(loaded).toEqual(["Support"]);
  });

  it("an unknown address marked by api/share.ts starts NotFound; an unmarked one starts nothing", async () => {
    await open("/no-such-page-e2", { unknown: true });
    expect(loaded).toEqual(["NotFound"]);
    loaded.length = 0;
    vi.resetModules();
    document.getElementById("root")?.remove();
    await open("/no-such-page-e2");
    expect(loaded).toEqual([]);
  });

  it("near-miss paths start none of these pages", async () => {
    for (const p of ["/helpers", "/fees/x", "/safety-tips", "/supports", "/shopsx", "/legal", "/searches", "/u", "/u/a/b"]) await open(p);
    expect(loaded).toEqual([]);
  });
});

describe("E2: api/share.ts marks only the catch-all 404's #root", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  beforeAll(async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in unit tests")));
    ensureOgShellSnapshot(resolve(__dirname, "../.."));
    const sharePath = ["..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("the unknown-address page carries data-lh-404 on #root; a known page and an unknown town do not", async () => {
    const nf = await (await handler.fetch(new Request("https://www.louisianahelpr.com/api/share?_og=notfound"))).text();
    expect(nf).toMatch(/<div id="root" data-lh-404=""/);
    for (const id of ["help", "hire/handyman/nowhere"]) {
      const html = await (await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=page&_id=${id}`))).text();
      expect(html, id).toMatch(/<div id="root"/);
      expect(html, id).not.toMatch(/data-lh-404/);
    }
  });
});
