/**
 * Fix queue 1203, packet Q4-47 (Declutter: Selling tab and seller tools), the two findings the first pass left open.
 *
 * DEC-354: "Drop the price?" pointed at listings that cannot be lowered (in a running shop sale, or at their lowest
 * price), counted every old listing while the drop plans loaded, and a notice for a listing no longer for sale opened
 * nothing and said nothing. Behaviour of the SQL half: src/test/pglite/declutterPriceNudgeSkipsSale.pglite.mjs
 * (6 PASS applied 3x; NEW_MIGRATION=skip 3 FAIL).
 *
 * DEC-366: Selling's first screen waited on declutter_selling_home and the away row, which started only after the app
 * drew and the listings came back. The entry now starts both when the link opens on Selling, and each read takes the
 * answer once.
 *
 * @mutate src/components/declutter/DeclutterPriceNudge.tsx |   if (!dropStates) return []; |   if (!dropStates) dropStates = new Map();
 * @mutate src/components/declutter/DeclutterPriceNudge.tsx |     else toast(t(item?.status === "paused" ? "dt5.nudge.paused" : "dt5.nudge.gone")); |
 * @mutate src/components/declutter/DeclutterPriceNudge.tsx | item?.status === "paused" ? "dt5.nudge.paused" : "dt5.nudge.gone" | "dt5.nudge.gone"
 * @mutate supabase/migrations/20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql |           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),\n      -- CHANGED 20261209190000 (DEC-354): which | ),\n      -- CHANGED 20261209190000 (DEC-354): which
 * @mutate supabase/migrations/20261211003000_declutter_away_back_notice_and_paused_clock.sql | so it is never told to drop it.\n       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL) | so it is never told to drop it.
 * @mutate src/boot/declutterMinePrefetch.ts |   if (new URLSearchParams(search).get("tab") === "selling") { |   if (false) {
 * @mutate src/lib/declutter/sellerTools.ts |   if (prefetched) return prefetched.value as SellingHome; |
 * @mutate src/lib/declutter/sellerTools.ts |   if (prefetched) return prefetched.value as { back_on: string } \| null; |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createClient } from "@supabase/supabase-js";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { newestFunction } from "@/test/helpers/parityReaders";
import type { DeclutterItem } from "@/lib/declutter/api";

const sb = vi.hoisted(() => ({ calls: [] as string[], uid: "11111111-2222-4333-8444-555555555555" }));
vi.mock("@/integrations/supabase/client", () => {
  const settle = (v: unknown) => Promise.resolve({ data: v, error: null, status: 200 });
  const chain = { select: () => chain, eq: () => chain, maybeSingle: () => settle({ back_on: "server" }) };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: { user: { id: sb.uid } } } }) },
      rpc: (fn: string) => { sb.calls.push(fn); return settle({ from: "server" }); },
      from: (t: string) => { sb.calls.push(t); return chain; },
    },
  };
});
const toastSpy = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(toastSpy, { error: vi.fn(), success: vi.fn() }) }));

const { priceNudgeItems, usePriceNudgeLink } = await import("@/components/declutter/DeclutterPriceNudge");
const { fetchMyAway, fetchSellingHome } = await import("@/lib/declutter/sellerTools");
const { DECLUTTER_MINE_PREFETCH_KEY, sellingTopUrls } = await import("@/boot/declutterMinePrefetch");
const { DECLUTTER_PREFETCH_KEY, startDeclutterPrefetch } = await import("@/boot/declutterPrefetch");
const { enDeclTop5 } = await import("@/lib/i18n/enDeclTop5");
const { esDeclTop5 } = await import("@/lib/i18n/esDeclTop5");

const ROOT = resolve(__dirname, "../../..");
const NOW = Date.now();
const DAY = 86_400_000;
const UID = sb.uid;
const BASE = "https://proj.supabase.co";
const item = (id: string, over: Partial<DeclutterItem> = {}) => ({
  id, status: "live", current_price_cents: 4000, price_cents: 4000, live_at: new Date(NOW - 20 * DAY).toISOString(), sale_mode: "offers", ...over,
}) as unknown as DeclutterItem;

afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  w[DECLUTTER_MINE_PREFETCH_KEY] = undefined;
  w[DECLUTTER_PREFETCH_KEY] = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  sb.calls.length = 0;
  toastSpy.mockClear();
  window.history.replaceState({}, "", "/");
});

/** The newest definition of `fn` across every migration, comments blanked. */
const newestBody = (fn: string) => blankSqlComments(newestFunction(fn).body);

describe("DEC-354: the price nudge only points at listings that can go lower", () => {
  it("DEC-354: the server leaves out shop sale and lowest-price listings, in the sweep and in Selling home's count, and names them", () => {
    const sweep = newestBody("declutter_price_nudge_sweep");
    const home = newestBody("declutter_selling_home");
    expect(sweep.length).toBeGreaterThan(500);
    expect(home.length).toBeGreaterThan(500);
    const openSale = "NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)";
    expect(sweep).toContain(openSale);
    const drops = home.slice(home.indexOf("'price_drops'"), home.indexOf("'savers_to_offer'"));
    expect(drops).toContain(openSale);
    expect(drops).toContain("public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL");
    const ids = drops.slice(drops.indexOf("'price_drop_ids'"));
    expect(ids).toContain(openSale);
    expect(ids).toContain("public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL");
  });

  it("DEC-354: with the server's list only those listings count, and nothing counts while the drop plans load", () => {
    const list = [item("sale"), item("floor"), item("ok")];
    const plans = new Map();
    expect(priceNudgeItems(list, plans).map((i) => i.id), "older server: the screen's own rule").toEqual(["sale", "floor", "ok"]);
    expect(priceNudgeItems(list, plans, ["ok"]).map((i) => i.id)).toEqual(["ok"]);
    expect(priceNudgeItems(list, plans, []), "the home read still loading").toEqual([]);
    expect(priceNudgeItems(list, undefined, ["ok"]), "drop plans still loading").toEqual([]);
  });

  it("DEC-354: Selling's summary and To do's Drop prices both use the server's list", () => {
    const view = blankComments([readFileSync(resolve(ROOT, "src/components/declutter/DeclutterHomeView.tsx"), "utf8"), readFileSync(resolve(ROOT, "src/components/declutter/DeclutterMyListingsView.tsx"), "utf8")].join("\n"));
    expect(view).toContain("priceNudgeItems(list, myDrops.data, nudge.ids)");
    const nudge = blankComments(readFileSync(resolve(ROOT, "src/components/declutter/DeclutterPriceNudge.tsx"), "utf8"));
    expect(nudge).toContain("home.data?.todo.price_drop_ids ?? null");
    expect(nudge).toContain("priceNudgeItems(items, drops.data ?? new Map(), liveCount === 0 ? null : ids)");
  });

  it("DEC-354: a notice for a listing no longer for sale says so, in English and Spanish", () => {
    const open = vi.fn();
    function Probe({ items }: { items: DeclutterItem[] }) {
      usePriceNudgeLink(items, open);
      return null;
    }
    render(<MemoryRouter initialEntries={["/declutter?tab=selling&manage=a0000000-0000-4000-8000-0000000000aa&drop=1"]}><Routes><Route path="/declutter" element={<Probe items={[item("a0000000-0000-4000-8000-0000000000aa", { status: "reserved" } as Partial<DeclutterItem>)]} />} /></Routes></MemoryRouter>);
    expect(open).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith("That listing isn't for sale anymore.");
    expect(enDeclTop5["dt5.nudge.gone"]).toBe("That listing isn't for sale anymore.");
    expect(esDeclTop5["dt5.nudge.gone"]).toBe("Ese anuncio ya no está a la venta.");
    expect(enDeclTop5["dt5.nudge.gone"] + esDeclTop5["dt5.nudge.gone"]).not.toMatch(/—/);
  });

  it("DEC-354: a notice for a listing Away mode paused says it is paused, not gone, in English and Spanish", () => {
    const open = vi.fn();
    function Probe({ items }: { items: DeclutterItem[] }) {
      usePriceNudgeLink(items, open);
      return null;
    }
    render(<MemoryRouter initialEntries={["/declutter?tab=selling&manage=a0000000-0000-4000-8000-0000000000ab&drop=1"]}><Routes><Route path="/declutter" element={<Probe items={[item("a0000000-0000-4000-8000-0000000000ab", { status: "paused" } as Partial<DeclutterItem>)]} />} /></Routes></MemoryRouter>);
    expect(open).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith("That listing is paused right now.");
    expect(toastSpy).not.toHaveBeenCalledWith("That listing isn't for sale anymore.");
    expect(enDeclTop5["dt5.nudge.paused"]).toBe("That listing is paused right now.");
    expect(esDeclTop5["dt5.nudge.paused"]).toBe("Ese anuncio está en pausa ahora.");
    expect(enDeclTop5["dt5.nudge.paused"] + esDeclTop5["dt5.nudge.paused"]).not.toMatch(/—/);
  });
});

const session = () => JSON.stringify({ access_token: "tok", expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: UID } });
const answering = () => vi.fn(async (url: string) => ({
  ok: true,
  json: async () => (url.includes("declutter_selling_home") ? { from: "prefetch" } : url.includes("declutter_seller_away") ? [{ back_on: "2026-12-20" }] : []),
}) as unknown as Response);
function signIn(path: string) {
  vi.stubEnv("VITE_SUPABASE_URL", BASE);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "pk");
  localStorage.setItem("sb-proj-auth-token", session());
  window.history.replaceState({}, "", path);
}

describe("DEC-366: Selling's two top reads start from the entry", () => {
  it("DEC-366: its URLs are the ones supabase-js builds for fetchSellingHome and fetchMyAway", () => {
    const c = createClient(BASE, "k");
    const url = (q: unknown) => (q as { url: URL }).url.toString();
    expect(sellingTopUrls(BASE, UID)).toEqual({
      home: url(c.rpc("declutter_selling_home")),
      away: url(c.from("declutter_seller_away").select("back_on").eq("seller_id", UID)),
    });
    const tools = blankComments(readFileSync(resolve(ROOT, "src/lib/declutter/sellerTools.ts"), "utf8"));
    expect(tools).toContain('supabase.rpc("declutter_selling_home")');
    expect(tools).toContain('supabase.from("declutter_seller_away").select("back_on").eq("seller_id", sellerId).maybeSingle()');
  });

  it("DEC-366: a link that opens on Selling starts both; another tab starts neither", () => {
    const f = answering();
    vi.stubGlobal("fetch", f);
    signIn("/declutter?tab=buying");
    startDeclutterPrefetch("/declutter");
    const top = sellingTopUrls(BASE, UID);
    const asked = () => (f.mock.calls as unknown as [string, RequestInit][]).map(([u]) => u);
    expect(asked().length, "the tab row's own reads still start").toBeGreaterThan(2);
    expect(asked()).not.toContain(top.home);
    expect(asked()).not.toContain(top.away);
    f.mockClear();
    signIn("/declutter?tab=selling");
    startDeclutterPrefetch("/declutter");
    expect(asked()).toContain(top.home);
    expect(asked()).toContain(top.away);
    const home = (f.mock.calls as unknown as [string, RequestInit][]).find(([u]) => u === top.home)!;
    expect(home[1].method).toBe("POST");
    expect((home[1].headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("DEC-366: each read takes the entry's answer once, then asks the server again", async () => {
    vi.stubGlobal("fetch", answering());
    signIn("/declutter?tab=selling");
    startDeclutterPrefetch("/declutter");
    expect(await fetchSellingHome()).toEqual({ from: "prefetch" });
    expect(await fetchMyAway("someone-else"), "another member's answer is never handed out").toEqual({ back_on: "server" });
    expect(await fetchMyAway(UID)).toEqual({ back_on: "2026-12-20" });
    expect(sb.calls).toEqual(["declutter_seller_away"]);
    expect(await fetchSellingHome(), "a refetch reaches the server").toEqual({ from: "server" });
    expect(await fetchMyAway(UID)).toEqual({ back_on: "server" });
    expect(sb.calls).toEqual(["declutter_seller_away", "declutter_selling_home", "declutter_seller_away"]);
  });

  it("DEC-366: not away (no row) hands over null; a refused read hands over nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: !url.includes("selling_home"), json: async () => [] }) as unknown as Response));
    signIn("/declutter?tab=selling");
    startDeclutterPrefetch("/declutter");
    expect(await fetchMyAway(UID)).toBeNull();
    expect(await fetchSellingHome()).toEqual({ from: "server" });
    expect(sb.calls).toEqual(["declutter_selling_home"]);
  });
});
