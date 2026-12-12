/**
 * FTUD-33 (Declutter first-time-user audit, 12-11, SEO everywhere): every item page sent noindex (page tag and
 * header, an out-of-date "sign-in only" reason) and the sitemap listed no items, so Google never showed a listing.
 * Now a live item page is indexed, a sold / removed / unknown one stays noindex (src/test/declutterShareCard.test.ts),
 * and /sitemap-items.xml lists every live item, named in robots.txt.
 * @mutate api/share.ts |     robots: DECLUTTER_ITEM_ROBOTS_OPEN,\n    noindexHeader: false, |     robots: DECLUTTER_ITEM_ROBOTS,\n    noindexHeader: true,
 * @mutate api/share.ts |       if (url.searchParams.get("_og") === "sitemap-items") return await itemSitemapResponse(); |
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";

const ITEM = "3f2a1b0c-1111-4222-8333-444455556666";
const ITEM2 = "4f2a1b0c-1111-4222-8333-444455556666";
let rows: unknown = [];
let restQuery = "";
let handler: { fetch: (req: Request) => Promise<Response> };

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
  vi.stubGlobal("fetch", async (url: string) => {
    const u = String(url);
    if (u.endsWith("/rest/v1/rpc/declutter_public_item_card")) {
      return new Response(JSON.stringify({ title: "Oak rocking chair", price_cents: 2500, area_label: "New Iberia", photo_id: null }), { status: 200 });
    }
    if (u.includes("/rest/v1/declutter_items?")) {
      restQuery = u;
      if (rows === "down") return new Response("no", { status: 500 });
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    throw new Error(`unexpected fetch ${u}`);
  });
  ensureOgShellSnapshot(resolve("."));
  handler = (await import(/* @vite-ignore */ ["..", "..", "api", "share"].join("/"))).default;
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("FTUD-33 live Declutter items reach Google", () => {
  it("a live item page is indexed, in the page and the header", async () => {
    const res = await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=declutter&_id=${ITEM}`));
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="index, follow"');
    expect(html).not.toContain('<meta name="robots" content="noindex');
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("/sitemap-items.xml lists each live item (lowercase id, lastmod day) and asks only for live ones", async () => {
    rows = [{ id: ITEM, live_at: "2026-12-10T15:00:00Z" }, { id: ITEM2.toUpperCase(), live_at: null }, { id: "not-an-id" }];
    const res = await handler.fetch(new Request("https://www.louisianahelpr.com/api/share?_og=sitemap-items"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/xml");
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([`https://www.louisianahelpr.com/declutter/item/${ITEM}`, `https://www.louisianahelpr.com/declutter/item/${ITEM2}`]);
    expect(xml).toContain("<lastmod>2026-12-10</lastmod>");
    expect(restQuery).toContain("status=eq.live");
    expect(restQuery).toContain("select=id,live_at");
  });

  it("a failed read answers 503, never an empty sitemap that would drop every item", async () => {
    rows = "down";
    const res = await handler.fetch(new Request("https://www.louisianahelpr.com/api/share?_og=sitemap-items"));
    expect(res.status).toBe(503);
  });

  it("vercel.json serves /sitemap-items.xml before the catch-all, and robots.txt names it", () => {
    const v = JSON.parse(readFileSync(resolve("vercel.json"), "utf8")) as { rewrites: { source: string; destination: string }[] };
    const i = v.rewrites.findIndex((r) => r.source === "/sitemap-items.xml" && r.destination === "/api/share?_og=sitemap-items");
    expect(i).toBeGreaterThan(-1);
    expect(i).toBeLessThan(v.rewrites.findIndex((r) => r.destination === "/index.html"));
    expect(readFileSync(resolve("public/robots.txt"), "utf8")).toContain("Sitemap: https://www.louisianahelpr.com/sitemap-items.xml");
  });
});
