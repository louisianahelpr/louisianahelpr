import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { FEATURE_SWITCH_KEYS } from "@/config/featureSwitches";

import { DECLUTTER_PREFETCH_KEY, FIRST_SCREEN_SWITCH_KEYS, startDeclutterPrefetch } from "./declutterPrefetch";
import {
  previewIsTopOfList,
  readFirstScreenPreview,
  takeFirstScreenBundleSellers,
  takeFirstScreenDropStates,
  takeFirstScreenItems,
  takeFirstScreenPhotos,
  takeFirstScreenSwitches,
  takeFirstScreenWatching,
  takeFirstScreenZipParish,
} from "@/lib/declutter/bootPrefetch";

// @mutate src/boot/storedSession.ts | return session.expires_at - nowS > MIN_TOKEN_LIFE_S ? { token: session.access_token, userId } : null; | return { token: session.access_token, userId };
// @mutate src/boot/declutterPrefetch.ts | if (path !== "/declutter" \|\| typeof fetch !== "function") return; | if (typeof fetch !== "function") return;
// @mutate src/lib/declutter/bootPrefetch.ts |   return ok ? (x as FirstScreenAnswer) : null; |   return x as FirstScreenAnswer;
// @mutate src/lib/declutter/browseReads.ts | const prefetched = await takeFirstScreenItems(); | const prefetched = null;
// @mutate src/lib/declutter/bootPrefetch.ts |   return a && !a.more ? a.items : null; |   return a ? a.items : null;
// @mutate src/lib/declutter/bootPrefetch.ts |   if (s.taken.has(part)) return null; |
// @mutate src/lib/declutter/bootPrefetch.ts |   if (userId !== undefined && userId !== s.userId) return null; |
// @mutate src/lib/declutter/bootPrefetch.ts |   if (!itemIds.every((id) => covered.has(id))) return null; |
// @mutate src/lib/declutter/bootPrefetch.ts |   return sellerIds.every((id) => asked.has(id)) ? a.bundle_sellers : null; |   return a.bundle_sellers;
// @mutate src/lib/declutter/bootPrefetch.ts |   if (!defaultView) return false; |
// @mutate src/lib/declutter/bootPrefetch.ts |   return known?.zip === zip && known.parish ? known.parish : null; |   return known?.parish ?? null;
// @mutate src/boot/signedInPrefetch.ts |   startDeclutterPrefetch(pathname); |
// @mutate src/boot/declutterPrefetch.ts |   while (rows < 4 && 338 + rows * (photo + 68) + photo / 2 < height) rows++; |
// @mutate src/boot/declutterPrefetch.ts |     if (p.high) link.setAttribute("fetchpriority", "high"); |     link.setAttribute("fetchpriority", "high");
// @mutate src/boot/declutterPrefetch.ts |     const at = slot++; |     const at = slot;

const BASE = "https://x.supabase.co";
const session = (expiresInS: number) =>
  JSON.stringify({ access_token: "tok", expires_at: Math.floor(Date.now() / 1000) + expiresInS, user: { id: "me" } });
const ANSWER = {
  switches: { declutter: true },
  items: [{ id: "a", seller_id: "s1", sale_mode: "offers", last_price_drop_on: null, drop_pct: 0 }, { id: "b", seller_id: "s2", sale_mode: null, last_price_drop_on: null }],
  more: false,
  near: null,
  photos: [{ item_id: "a" }, { item_id: "b" }],
  watching: ["a"],
  bundle_sellers: ["s1"],
  zip_parish: { zip: "70501", parish: "Lafayette" },
};
const stubAnswer = (body: unknown = ANSWER, status = 200) => {
  const f = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal("fetch", f);
  vi.stubEnv("VITE_SUPABASE_URL", BASE);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "k");
  return f;
};
const start = () => {
  localStorage.setItem("sb-x-auth-token", session(3600));
  startDeclutterPrefetch("/declutter");
};

afterEach(() => {
  (window as unknown as Record<string, unknown>)[DECLUTTER_PREFETCH_KEY] = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe("the entry's /declutter first screen", () => {
  it("asks the one read, sending the member's session and every switch", () => {
    const f = stubAnswer();
    start();
    const [url, init] = f.mock.calls[0] as unknown as [string, { method: string; headers: Record<string, string>; body: string }];
    expect(url).toBe(`${BASE}/rest/v1/rpc/declutter_first_screen`);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body).p_switch_keys).toEqual([...FEATURE_SWITCH_KEYS]);
  });

  it("its switch keys are FEATURE_SWITCH_KEYS exactly, in a list the server accepts (at most 64)", () => {
    expect(FIRST_SCREEN_SWITCH_KEYS).toEqual([...FEATURE_SWITCH_KEYS]);
    expect(FIRST_SCREEN_SWITCH_KEYS.length).toBeGreaterThan(20);
    expect(FIRST_SCREEN_SWITCH_KEYS.length).toBeLessThanOrEqual(64);
  });

  it("the server answers every column Browse's reads ask for, and no other", () => {
    // ITEM_COLUMNS lives in myReads.ts (B87), DROP_COLUMNS in api.ts.
    const api = blankComments(readFileSync("src/lib/declutter/browseReads.ts", "utf8") + readFileSync("src/lib/declutter/myReads.ts", "utf8"));
    const quoted = (name: string) => (api.match(new RegExp(`const ${name} =\\s*"([^"]+)"`))?.[1] ?? "").split(", ");
    const asked = [...quoted("ITEM_COLUMNS"), ...quoted("DROP_COLUMNS")];
    expect(asked.length).toBeGreaterThan(15);
    // The NEWEST definition (B82's 20261101092004 restated it), whatever file holds it.
    const sql = blankSqlComments(effectiveDefs("supabase/migrations").get("declutter_first_screen")?.stmt ?? "");
    const selected = (sql.match(/SELECT (i\.id,[\s\S]*?),\s*CASE WHEN/)?.[1] ?? "").split(",").map((c) => c.trim().replace(/^i\./, ""));
    expect(selected.sort()).toEqual(asked.sort());
  });

  it("each read takes its part once", async () => {
    stubAnswer();
    start();
    expect(await takeFirstScreenSwitches("me")).toEqual({ declutter: true });
    expect(await takeFirstScreenSwitches("me")).toBeNull();
    expect((await takeFirstScreenItems())?.map((i) => i.id)).toEqual(["a", "b"]);
    expect(await takeFirstScreenItems()).toBeNull();
    expect(await takeFirstScreenPhotos(["a"])).toEqual([{ item_id: "a" }]);
    expect(await takeFirstScreenPhotos(["a"])).toBeNull();
    expect((await takeFirstScreenDropStates(["a", "b"]))?.map((i) => i.id)).toEqual(["a", "b"]);
    expect(await takeFirstScreenDropStates(["a", "b"])).toBeNull();
    expect(await takeFirstScreenBundleSellers(["s1", "s2"])).toEqual(["s1"]);
    expect(await takeFirstScreenBundleSellers(["s1", "s2"])).toBeNull();
    expect(await takeFirstScreenWatching("me")).toEqual(["a"]);
    expect(await takeFirstScreenWatching("me")).toBeNull();
  });

  // Signed out (no session stored at all) now gets the guest reads instead: src/boot/guestDeclutterPrefetch.test.ts (Q2705).
  it("does nothing on another page, or with a session near expiry, malformed or nameless", () => {
    const f = stubAnswer();
    localStorage.setItem("sb-x-auth-token", session(3600));
    startDeclutterPrefetch("/home");
    localStorage.setItem("sb-x-auth-token", session(10));
    startDeclutterPrefetch("/declutter");
    localStorage.setItem("sb-x-auth-token", "not json");
    startDeclutterPrefetch("/declutter");
    localStorage.setItem("sb-x-auth-token", JSON.stringify({ access_token: "t", expires_at: 9999999999 }));
    startDeclutterPrefetch("/declutter");
    expect(f).not.toHaveBeenCalled();
  });

  it("not deployed yet (404), refused, a broken answer or no network hands nothing over, so today's reads run", async () => {
    for (const stub of [
      () => stubAnswer({ code: "PGRST202" }, 404),
      () => stubAnswer({ message: "no" }, 500),
      () => stubAnswer({ items: "not a list" }),
      () => vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline")))),
    ]) {
      stub();
      vi.stubEnv("VITE_SUPABASE_URL", BASE);
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "k");
      start();
      expect(await takeFirstScreenItems()).toBeNull();
      expect(await takeFirstScreenSwitches("me")).toBeNull();
      expect(await takeFirstScreenPhotos(["a"])).toBeNull();
      expect(await takeFirstScreenDropStates(["a"])).toBeNull();
      expect(await takeFirstScreenBundleSellers(["s1"])).toBeNull();
      expect(await takeFirstScreenWatching("me")).toBeNull();
      expect(await readFirstScreenPreview()).toBeNull();
    }
  });

  it("another member's reads never take this member's answer", async () => {
    stubAnswer();
    start();
    expect(await takeFirstScreenSwitches("someone-else")).toBeNull();
    expect(await takeFirstScreenSwitches(null)).toBeNull();
    expect(await takeFirstScreenWatching("someone-else")).toBeNull();
  });

  it("what the answer did not cover is left to the page", async () => {
    stubAnswer();
    start();
    expect(await takeFirstScreenPhotos(["a", "not-covered"])).toBeNull();
    expect(await takeFirstScreenDropStates(["a", "not-covered"])).toBeNull();
    expect(await takeFirstScreenBundleSellers(["s1", "not-covered"])).toBeNull();
  });

  it("a capped answer is never the live list; it is only a preview", async () => {
    stubAnswer({ ...ANSWER, more: true, near: { lat: 30.45, lng: -91.15 } });
    start();
    expect(await takeFirstScreenItems()).toBeNull();
    const p = await readFirstScreenPreview();
    expect(p?.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(p?.near).toEqual({ lat: 30.45, lng: -91.15 });
  });

  it("the ZIP's parish is handed over only for that same ZIP, and only when the server knew it", async () => {
    stubAnswer();
    start();
    expect(await takeFirstScreenZipParish("70501")).toBe("Lafayette");
    expect(await takeFirstScreenZipParish("70501")).toBeNull();
    (window as unknown as Record<string, unknown>)[DECLUTTER_PREFETCH_KEY] = undefined;
    stubAnswer();
    start();
    expect(await takeFirstScreenZipParish("70808")).toBeNull();
    (window as unknown as Record<string, unknown>)[DECLUTTER_PREFETCH_KEY] = undefined;
    stubAnswer({ ...ANSWER, zip_parish: { zip: "70501", parish: null } });
    start();
    expect(await takeFirstScreenZipParish("70501")).toBeNull();
  });

  it("a whole answer is no preview", async () => {
    stubAnswer();
    start();
    expect(await readFirstScreenPreview()).toBeNull();
  });

  it("an old answer is not handed out", async () => {
    stubAnswer();
    start();
    expect(await takeFirstScreenItems(Date.now() + 60_000)).toBeNull();
    expect(await readFirstScreenPreview(Date.now() + 60_000)).toBeNull();
  });

  it("the preview shows only when it is the exact top of the final list", () => {
    const here = { lat: 30.45, lng: -91.15 };
    expect(previewIsTopOfList(here, { ...here }, true)).toBe(true);
    expect(previewIsTopOfList(null, null, true)).toBe(true);
    expect(previewIsTopOfList(here, { lat: 30.46, lng: -91.15 }, true)).toBe(false); // a device fix or a ZIP's centre
    expect(previewIsTopOfList(null, here, true)).toBe(false); // newest first, but the browser will sort by distance
    expect(previewIsTopOfList(here, null, true)).toBe(false);
    expect(previewIsTopOfList(here, here, false)).toBe(false); // a search, filter, distance or other sort
  });

  it("the entry starts it, and every read on the page takes its part", () => {
    const code = (p: string) => blankComments(readFileSync(p, "utf8"));
    // B78: through the entry's one signed-in prefetch door (src/boot/signedInPrefetch.ts).
    expect(code("src/entry.ts")).toMatch(/if \(hasToken\(\) && \/\^\\\/\(declutter\(\\\/item\\\/\[\\w-\]\+\)\?\|shops\|home\|jobs\(\\\/\[0-9a-f-\]\{36\}\)\?\|posts\|profile\)\?\\\/\?\$\/\.test\(window\.location\.pathname\)\) \{\s*void signedInPrefetch\(\)\s*\.then\(\(m\) => m\?\.startSignedInPrefetch\(window\.location\.pathname\)\)/);
    expect(code("src/boot/signedInPrefetch.ts")).toContain("startDeclutterPrefetch(pathname);");
    const api = code("src/lib/declutter/browseReads.ts");
    for (const call of ["takeFirstScreenItems()", "takeFirstScreenPhotos(itemIds)", "takeFirstScreenDropStates(itemIds)", "takeFirstScreenWatching(userId)"]) {
      expect(api).toContain(call);
    }
    expect(code("src/lib/declutter/bundle.ts")).toContain("takeFirstScreenBundleSellers(sellerIds)");
    expect(code("src/hooks/useFeature.ts")).toContain("takeFirstScreenSwitches(uid)");
  });
});

describe("the first cards' photos start from the entry's answer (B96, Q2705/Q2708)", () => {
  it("are the card's own src and srcSet, for the grid slots above the fold (the member's own included), each by its first photo", async () => {
    const { photoCardUrl, photoPublicUrl, CARD_PHOTO_PX } = await import("@/lib/declutter/api");
    const { cardPhotoSrcSet, CARD_PHOTO_SIZES } = await import("@/lib/declutter/photoSizes");
    const { firstCardPhotoPreloads, CARD_SIZES } = await import("./declutterPrefetch");
    expect(CARD_SIZES).toBe(CARD_PHOTO_SIZES);
    const base = import.meta.env.VITE_SUPABASE_URL as string;
    const answer = {
      items: [{ id: "mine", seller_id: "me" }, { id: "a", seller_id: "s1" }, { id: "nophoto", seller_id: "s2" }, { id: "b", seller_id: "s2" }, { id: "c", seller_id: "s3" }],
      photos: [
        { item_id: "mine", storage_path: "u/declutter/mine/1.jpg" },
        { item_id: "b", storage_path: "u/declutter/b/first.jpg" },
        { item_id: "a", storage_path: "u/declutter/a/first.jpg" },
        { item_id: "a", storage_path: "u/declutter/a/second.jpg" },
        { item_id: "c", storage_path: "u/declutter/c/1.jpg" },
      ],
    };
    const card = (path: string, high: boolean) => ({ href: photoCardUrl(path), srcset: cardPhotoSrcSet(photoPublicUrl(path), photoCardUrl(path), CARD_PHOTO_PX), high });
    // 375x812: four slots (two rows): mine, a, "nophoto" (the grid draws its card, no photo), b; c is below the fold.
    expect(firstCardPhotoPreloads(base, answer, { width: 375, height: 812 })).toEqual([
      card("u/declutter/mine/1.jpg", true), card("u/declutter/a/first.jpg", true), card("u/declutter/b/first.jpg", false),
    ]);
    // 375x667: the first row only.
    expect(firstCardPhotoPreloads(base, answer, { width: 375, height: 667 })).toEqual([card("u/declutter/mine/1.jpg", true), card("u/declutter/a/first.jpg", true)]);
    for (const bad of [null, {}, { items: "x", photos: [] }, { items: [], photos: [] }]) expect(firstCardPhotoPreloads(base, bad)).toEqual([]);
  });

  it("the entry's above-the-fold count is Browse's own (a copy, held equal here)", async () => {
    const { bootAboveFoldCount, bootFirstRowCount } = await import("./declutterPrefetch");
    const { declutterAboveFoldCount, declutterFirstRowCount } = await import("@/components/declutter/DeclutterSkeletons");
    let tried = 0;
    for (let width = 320; width <= 1920; width += 7) {
      for (let height = 480; height <= 1400; height += 13) {
        expect(bootAboveFoldCount(width, height), `${width}x${height}`).toBe(declutterAboveFoldCount(false, width, height));
        tried++;
      }
      expect(bootFirstRowCount(width), `${width}`).toBe(declutterFirstRowCount(false, width));
    }
    expect(tried).toBeGreaterThan(10000);
  });

  it("the entry adds them as image preloads once the answer is in", async () => {
    const body = { ...ANSWER, photos: [{ item_id: "a", storage_path: "u/a.jpg" }, { item_id: "b", storage_path: "u/b.jpg" }] };
    stubAnswer(body);
    start();
    const slot = (window as unknown as Record<string, { answer: Promise<unknown> }>)[DECLUTTER_PREFETCH_KEY];
    await slot.answer;
    await new Promise((r) => setTimeout(r, 0));
    const links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')];
    try {
      expect(links.map((l) => l.href)).toEqual([`${BASE}/storage/v1/render/image/public/job-photos/u/a.jpg?width=480&height=480&resize=cover&quality=55`, `${BASE}/storage/v1/render/image/public/job-photos/u/b.jpg?width=480&height=480&resize=cover&quality=55`]);
      for (const l of links) expect([l.getAttribute("imagesizes"), l.getAttribute("fetchpriority")]).toEqual(["(min-width: 640px) 250px, calc(50vw - 26px)", "high"]);
    } finally {
      links.forEach((l) => l.remove());
    }
  });

  it("on a 375x812 phone it preloads both rows above the fold, only the first at high priority", async () => {
    const body = { ...ANSWER, items: ["a", "b", "c", "d", "e"].map((id) => ({ id, seller_id: "s" })), photos: ["a", "b", "c", "d", "e"].map((id) => ({ item_id: id, storage_path: `u/${id}.jpg` })) };
    vi.stubGlobal("innerWidth", 375);
    vi.stubGlobal("innerHeight", 812);
    stubAnswer(body);
    start();
    await (window as unknown as Record<string, { answer: Promise<unknown> }>)[DECLUTTER_PREFETCH_KEY].answer;
    await new Promise((r) => setTimeout(r, 0));
    const links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')];
    try {
      expect(links.map((l) => [l.href.replace(/^.*\/job-photos\/|\?.*$/g, ""), l.getAttribute("fetchpriority")])).toEqual([
        ["u/a.jpg", "high"], ["u/b.jpg", "high"], ["u/c.jpg", null], ["u/d.jpg", null],
      ]);
    } finally {
      links.forEach((l) => l.remove());
    }
  });

  it("a link that opens on another tab or sub-view preloads none", async () => {
    const body = { ...ANSWER, photos: [{ item_id: "a", storage_path: "u/a.jpg" }] };
    for (const search of ["?tab=selling", "?tab=buying", "?view=deliver", "?view=mine"]) {
      window.history.replaceState(null, "", `/declutter${search}`);
      stubAnswer(body);
      start();
      await (window as unknown as Record<string, { answer: Promise<unknown> }>)[DECLUTTER_PREFETCH_KEY].answer;
      await new Promise((r) => setTimeout(r, 0));
      expect(document.head.querySelectorAll('link[rel="preload"][as="image"]').length, search).toBe(0);
    }
    window.history.replaceState(null, "", "/declutter?tab=browse");
    stubAnswer(body);
    start();
    await (window as unknown as Record<string, { answer: Promise<unknown> }>)[DECLUTTER_PREFETCH_KEY].answer;
    await new Promise((r) => setTimeout(r, 0));
    const links = [...document.head.querySelectorAll('link[rel="preload"][as="image"]')];
    window.history.replaceState(null, "", "/");
    links.forEach((l) => l.remove());
    expect(links.length, "?tab=browse").toBe(1);
  });
});
