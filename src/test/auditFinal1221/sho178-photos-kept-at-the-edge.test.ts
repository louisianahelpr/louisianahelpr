import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SHO-178 (Q2208): a public shop photo is kept at the CDN edge, so a full shop page does not cost two database calls
 * per photo per visitor, and a hidden or paused shop still stops showing within minutes.
 *
 * @mutate api/shop-photo.ts | "Vercel-CDN-Cache-Control": `public, s-maxage=${SHOP_PHOTO_CDN_SECONDS}`, | "X-Off": "1",
 * @mutate api/shop-photo.ts | if (upstream.status !== 200 | if (upstream.status > 599
 * @mutate src/lib/shopPhotoBase.ts | project === LIVE_PROJECT ? | project === "" ?
 */
const LIVE = "https://fncmgoasalhdgfwzhsqa.supabase.co";
const ID = "7c0c9a4e-1111-4222-8333-444455556666";
const REF = `${ID}.1790000000.${"a".repeat(32)}`;
const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

async function ask(query: string, headers: Record<string, string> = {}) {
  const route = (await import("../../../api/shop-photo")).default;
  return route.fetch(new Request(`https://www.louisianahelpr.com/api/shop-photo${query}`, { headers }));
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", LIVE);
  vi.stubGlobal("fetch", fetched);
  fetched.mockReset();
  fetched.mockImplementation(async () => new Response("photo", { status: 200, headers: { "Content-Type": "image/webp", Vary: "Accept" } }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("SHO-178: photos through the edge cache", () => {
  it("every public photo address is the cached route on the live site, and the edge function elsewhere", async () => {
    const { publicPhotoUrl } = await import("@/lib/shops/publicShop");
    const { shopBrowsePhotoUrl } = await import("@/lib/shops/browsePhoto");
    const { listingPhotoUrl } = await import("@/lib/profileLink/api");
    const urls = [publicPhotoUrl(ID, "item"), shopBrowsePhotoUrl(REF, 320, "wide"), listingPhotoUrl(ID)];
    for (const u of urls) {
      expect(u.startsWith("https://www.louisianahelpr.com/api/shop-photo?")).toBe(true);
      // Each address the app builds is one the route accepts: a refused one would be a broken photo.
      expect((await ask(new URL(u).search)).status).toBe(200);
    }
    vi.stubEnv("VITE_SUPABASE_URL", "https://staging.supabase.co");
    expect(publicPhotoUrl(ID, "item")).toBe(`https://staging.supabase.co/functions/v1/shop-photo?id=${ID}&kind=item&w=640`);
  });

  it("keeps a photo at the edge for five minutes, never longer, so hiding a shop still takes effect in minutes", async () => {
    const res = await ask(`?r=${REF}&w=320&sq=1`, { Accept: "image/webp" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("photo");
    const cdn = res.headers.get("Vercel-CDN-Cache-Control") ?? "";
    expect(Number(/s-maxage=(\d+)/.exec(cdn)?.[1])).toBe(300);
    expect(cdn).not.toContain("stale");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(res.headers.get("Vary")).toBe("Accept");
    expect(fetched.mock.calls[0][1]?.headers).toEqual({ Accept: "image/webp" });
  });

  it("a hidden shop's photo is a 404 for a minute at most", async () => {
    fetched.mockImplementation(async () => new Response("Not found", { status: 404 }));
    const res = await ask(`?id=${ID}&kind=shop&w=640`);
    expect(res.status).toBe(404);
    expect(res.headers.get("Vercel-CDN-Cache-Control")).toBe("public, s-maxage=60");
  });

  it.each([429, 502, 503])("a %s sends the visitor to the edge function on their own address, never kept", async (status) => {
    fetched.mockImplementation(async () => new Response("no", { status }));
    const res = await ask(`?id=${ID}&kind=shop&w=640`);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`${LIVE}/functions/v1/shop-photo?id=${ID}&kind=shop&w=640`);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(["", `?id=${ID}&w=640`, `?id=${ID}&kind=shop&w=641`, `?id=${ID}&kind=shop&w=640&x=1`, `?id=${ID}&kind=shop&w=640&w=640`, "?id=../x&kind=shop&w=640", `?r=${REF}&id=${ID}&kind=shop&w=640`])(
    "refuses %s without asking anyone",
    async (query) => {
      expect((await ask(query)).status).toBe(404);
      expect(fetched).not.toHaveBeenCalled();
    },
  );
});
