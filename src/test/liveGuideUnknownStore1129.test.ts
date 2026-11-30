/**
 * A live gift-guide copy that names a store page this build does not know never breaks the guide (Q2845, Q2846,
 * Q2847). Live bug 2026-11-30 02:52Z (read-only prod SQL, error_logs): "gift guides: https://go.shopmy.us/p-111498488
 * is on no store in STORES", an unhandled rejection. The Grinch Tonie (store "store-tonies", added 2026-11-26 in
 * 004dce5f91) reached a build older than that through the live data (src/lib/liveGuideData.ts), and the guide's
 * applyChunk (src/content/giftGuideCatalog.ts) threw on it; a SAVED copy would throw on every later open of the guide
 * until the app updated. Now the live copy's unplaceable pick is left out and every other pick draws. The bundled
 * chunk stays strict: a store missing from the build's own data is still a content error that throws.
 *
 * @mutate src/content/giftGuideCatalog.ts |     const picks = c === chunk ? c.picks : liveStorePicks(c.picks); |     const picks = c.picks;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { liveDataHash } from "@/lib/giftGuideLiveDataShared.mjs";

const ROOT = resolve(__dirname, "../..");
type Pick = { name: string; href: string; store?: string; price?: number; image?: string };
type Chunk = { picks: Pick[] };
const KIDS = JSON.parse(readFileSync(join(ROOT, "src/content/giftGuidePicks/kids.json"), "utf8")) as Chunk;
const BUNDLE_AT = "2026-11-23T12:00:00.000Z";
const LATER = "2026-11-29T15:00:00.000Z";

/** A pick from a newer site: a ShopMy link on a store page this build has never heard of. */
const FUTURE_PICK: Pick = { ...KIDS.picks[0], name: "Future Store Pick", href: "https://go.shopmy.us/p-999999999", store: "store-added-after-this-build" };
const withFuture: Chunk = { ...KIDS, picks: [FUTURE_PICK, ...KIDS.picks] };

function stubFetch(routes: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!(url in routes)) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(routes[url]), { status: 200 });
  }));
}

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a live copy naming a store this build lacks", () => {
  it("the fixture really is unplaceable: no store in this build carries its store page (the floor)", async () => {
    // Pins that the store is truly unknown, so the two cases below test the live path, not a lucky store match.
    const cat = await import("@/content/giftGuideCatalog");
    expect(Object.keys(cat.STORES)).not.toContain(FUTURE_PICK.store);
    expect(Object.keys(cat.STORES).length).toBeGreaterThan(20);
  });

  it("a SAVED copy (app relaunch) draws the guide without the unknown pick, and does not throw", async () => {
    const lv = await import("@/lib/liveGuideData");
    lv._resetLiveGuideDataForTests({ builtAt: BUNDLE_AT, origin: "" });
    window.localStorage.setItem("lh-live-guide-data:picks/kids", JSON.stringify({ hash: liveDataHash(withFuture), builtAt: LATER, value: withFuture }));
    const cat = await import("@/content/giftGuideCatalog");
    await expect(cat.loadGuidePicks("kids")).resolves.toBeUndefined();
    const picks = cat.guideBySlug("kids")?.picks ?? [];
    expect(picks.length).toBeGreaterThan(10);
    expect(picks.some((p) => p.name === "Future Store Pick")).toBe(false);
    expect(picks.some((p) => p.name === KIDS.picks[0].name)).toBe(true);
  });

  it("a FETCHED copy swaps in without the unknown pick (no unhandled rejection)", async () => {
    const lv = await import("@/lib/liveGuideData");
    lv._resetLiveGuideDataForTests({ builtAt: BUNDLE_AT, origin: "" });
    const hash = liveDataHash(withFuture);
    const path = `/gift-guides/data/picks-kids.${hash}.json`;
    stubFetch({ "/gift-guides/data/manifest.json": { v: 1, builtAt: LATER, files: { "picks/kids": { hash, path } } }, [path]: withFuture });
    const cat = await import("@/content/giftGuideCatalog");
    await cat.loadGuidePicks("kids");
    const before = cat.guidePicksVersion();
    await expect(lv.refreshLiveGuideData()).resolves.toBeUndefined();
    expect(cat.guidePicksVersion()).toBe(before + 1);
    expect((cat.guideBySlug("kids")?.picks ?? []).some((p) => p.name === "Future Store Pick")).toBe(false);
  });
});
