/**
 * FTUD-201 + FTUD-203 (Declutter first-time-user audit 12-11): the Facebook/Messenger card leads with the price and
 * stays near 45 characters, says pickup or delivery, and the Smart App Banner opens the app on the item.
 * @mutate api/share.ts |     ogTitle: itemOgTitle(title, price), |     ogTitle: clean(`${title} · ${price}`, 100),
 * @mutate api/share.ts |     (_m, head: string, tail: string) => head + escapeAttr(appArgumentFor(meta.url)) + tail, |     (_m, head: string, tail: string) => head + "helpr://" + tail,
 * @mutate api/share.ts |     ? `From a neighbor${from}. Pick up, or get it delivered. Pay safely on Louisiana Helpr.` |     ? `From a neighbor${from}. Pay safely on Louisiana Helpr, then pick it up.`
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";

const ITEM = "3f2a1b0c-1111-4222-8333-444455556666";

describe("FTUD-201/203: the Declutter item link card", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  let answer: unknown = null;
  beforeAll(async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).endsWith("/rest/v1/rpc/declutter_public_item_card")) {
        return new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error("unexpected fetch");
    });
    ensureOgShellSnapshot(resolve("."));
    const sharePath = ["..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const html = async () =>
    (await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=declutter&_id=${ITEM}`))).text();
  const meta = (h: string, attr: string) => h.match(new RegExp(`<meta ${attr} content="([^"]*)"`))?.[1] ?? null;

  it("the bold title leads with the price and stays near 45 characters, so Facebook never cuts the price off", async () => {
    answer = { title: "Soccer party favors for 24 kids, cups, plates, banners and more", price_cents: 1100, area_label: "Lafayette", photo_id: null, pickup: true };
    const h = await html();
    const title = meta(h, 'property="og:title"') ?? "";
    expect(title.startsWith("$12.25 · Soccer Party Favors")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(45);
    expect(title.endsWith("…")).toBe(true);
  });

  // PUB-08 (audit 12-27): "from $5" stood on large items whose delivery costs $50, so the card names no amount.
  it("a pickup item says pickup or delivery, with no delivery price", async () => {
    answer = { title: "Oak chair", price_cents: 2500, area_label: "Lafayette", photo_id: null, pickup: true };
    expect(meta(await html(), 'property="og:description"')).toBe("From a neighbor in Lafayette. Pick up, or get it delivered. Pay safely on Louisiana Helpr.");
  });

  it("the Smart App Banner's app-argument opens the app on this item, not the home screen", async () => {
    answer = { title: "Oak chair", price_cents: 2500, area_label: "Lafayette", photo_id: null, pickup: true };
    const h = await html();
    expect(meta(h, 'name="apple-itunes-app"')).toBe(`app-id=6754470134, app-argument=helpr:///declutter/item/${ITEM}`);
  });
});
