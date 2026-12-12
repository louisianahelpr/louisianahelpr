/**
 * Declutter trades slice 3 (owner 10-31): the trade cards. Selling shows each open trade offer with Accept / Decline
 * and counts it under "To answer"; Buying shows the member's trade offers with Take it back while open; an accepted
 * trade points to the pickup choice only while the member's own $0 line still waits for it.
 * Server: src/test/declutterTrades.test.ts, src/test/pglite/declutterTrades.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |       {open && t.my_side === "seller" && ( |       {open && (
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | {open && t.my_side === "buyer" && (\n        <Button type="button" variant="outline" data-trade-withdraw="" | {t.my_side === "buyer" && (\n        <Button type="button" variant="outline" data-trade-withdraw=""
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |       {t.status === "accepted" && t.my_line_status === "in_cart" && ( |       {t.status === "accepted" && (
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |   return (useMyTrades("seller", userId).data ?? []).filter((t) => t.status === "open" && new Date(t.respond_by).getTime() > now).length; |   return 0;
 * @mutate src/components/declutter/DeclutterMineViews.tsx | + bundleAsks + tradeAsks + freeAsks.length; | + bundleAsks + freeAsks.length;
 * @mutate src/lib/declutter/trades.ts |     my_line_status: (side === "seller" ? seller_line : buyer_line)?.status ?? null, |     my_line_status: (side === "seller" ? buyer_line : seller_line)?.status ?? null,
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |       {t.talk_order_id && t.my_line_status !== "paid" && <TradeTalkButton orderId={t.talk_order_id} />}\n |
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | {t.talk_order_id && t.my_line_status !== "paid" && | {t.talk_order_id &&
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |     next.set("order_talk", orderId); |     next.set("talk", orderId);
 * @mutate src/lib/i18n/enDeclSellTabs.ts | "dsl.tr.answerBy": "Answer · | "dsl.tr.answerBy": "Answer:
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | variant="outline" size="sm" data-trade-decline="" | variant="ghost" size="sm" data-trade-decline=""
 * Walk 3 DS3-2 (12-01): the seller's two answers ask first in the cash offer's sheet, with its words and 44px height.
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | disabled={act.isPending} onClick={() => setAsking("accept")}>{tr("dsl.tr.accept")} | disabled={act.isPending} onClick={() => act.mutate("accept")}>{tr("dsl.tr.accept")}
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | disabled={act.isPending} onClick={() => setAsking("decline")}>{tr("dsl.tr.decline")} | disabled={act.isPending} onClick={() => act.mutate("decline")}>{tr("dsl.tr.decline")}
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | <Button type="button" size="sm" className="btn-grad-primary" data-trade-accept="" | <Button type="button" className="btn-grad-primary" data-trade-accept=""
 * @mutate src/lib/i18n/enDeclSellTabs.ts | "dsl.tr.decline": "Say no", | "dsl.tr.decline": "Decline",
 * Audit 11-10 F360c: the accepted trade's link opens the cart's trade checkout (the one pickup step), not a reload.
 * Area 06 L8/L9 (11-18): a finished trade reads in the past; an ended trade sits below the ones still to answer.
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |   const done = t.status === "completed"; |   const done = false;
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | .sort((a, b) => Number(ended(a)) - Number(ended(b))) | .sort(() => 0)
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | if (goToTradeCheckout((t.my_side === "seller" ? t.offered : t.item)?.id)) e.preventDefault(); | void e;
 * FTUD-164: the seller judges an offered item by its photo, condition and distance, on the card.
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |   const facts = t.my_side === "seller" && get ? offeredFacts(get, give) : null; |   const facts = null as ReturnType<typeof offeredFacts> \| null;
 * @mutate src/lib/declutter/trades.ts | current_price_cents, condition_stars, area_label, area_lat, area_lng, photos:declutter_item_photos(storage_path, position)) | current_price_cents)
 * FTUD-165: one timeline for both pickups on the accepted trade card, and no "cart" in the seller's words.
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx |       <PickupTimeline t={t} />\n |
 * @mutate src/lib/declutter/trades.ts |     their_line_status: (side === "seller" ? buyer_line : seller_line)?.status ?? null, |     their_line_status: (side === "seller" ? seller_line : buyer_line)?.status ?? null,
 * FTUD-166: Selling keeps every trade from the last 7 days, as Buying does, not only open and accepted ones.
 * @mutate src/lib/declutter/trades.ts | base.or(`status.in.(open,accepted),created_at.gte.${since}`) | base.in("status", ["open", "accepted"])
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import type { MyTrade } from "@/lib/declutter/trades";
import { deadlineWords } from "@/lib/declutter/timeLeft";

const later = new Date(Date.now() + 10 * 3_600_000).toISOString();
const lamp = { id: "lamp", title: "Lamp", current_price_cents: 2000 };
const chair = { id: "chair", title: "Chair", current_price_cents: 3000 };
const row = (over: Partial<MyTrade>): MyTrade => ({
  id: "t1", status: "open", respond_by: later, created_at: later, my_side: "seller", item: lamp, offered: chair, my_line_status: null, talk_order_id: null, buyer_display: null, ...over,
});

const state = { rows: [] as MyTrade[], sent: [] as [string, string][] };

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/trades", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/trades")>()),
  fetchMyTrades: async (side: string) => state.rows.map((r) => ({ ...r, my_side: side })),
  respondSwap: async (id: string, a: string) => {
    state.sent.push([id, a]);
    return a;
  },
}));

// fetchMyTrades' own mapping (the talk test below): the Supabase read answers these rows.
const supa = { rows: [] as unknown[], select: "", names: [] as unknown[], rpcs: [] as string[], filters: [] as string[] };
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    eq: () => chain,
    in: (c: string, v: string[]) => { supa.filters.push(`in:${c}:${v.join(",")}`); return chain; },
    gte: (c: string, v: string) => { supa.filters.push(`gte:${c}:${v}`); return chain; },
    or: (f: string) => { supa.filters.push(`or:${f}`); return chain; },
    order: () => chain,
    limit: async () => ({ data: supa.rows, error: null }),
  };
  return { supabase: {
    from: () => ({ select: (cols: string) => { supa.select = cols; return chain; } }),
    // F356 follow-up: declutter_my_trade_buyer_names (20261112004253).
    rpc: async (fn: string) => { supa.rpcs.push(fn); return { data: supa.names, error: null }; },
    // FTUD-164: the offered item's photo URL (photoPublicUrl).
    storage: { from: (bucket: string) => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://unit-test.invalid/storage/v1/object/public/${bucket}/${p}` } }) }) },
  } };
});

const { TradeOffersSection } = await import("@/components/declutter/DeclutterTradeOffers");
const { useLocation } = await import("react-router-dom");
function Where() {
  const l = useLocation();
  return <span data-testid="where">{l.search}</span>;
}

let client: QueryClient;
/** Every query this render started has settled: the "nothing shows" asserts below wait for the DATA, not first paint. */
const settled = (c: QueryClient) => c.getQueryCache().getAll().some((q) => q.state.status === "success") && c.getQueryCache().getAll().every((q) => q.state.fetchStatus === "idle");

const show = (side: "buyer" | "seller") =>
  render(
    <QueryClientProvider client={(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <MemoryRouter>
        <TradeOffersSection side={side} userId="u1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const src = (f: string) => blankComments(readFileSync(f, "utf8"));

beforeEach(() => {
  state.rows = [];
  state.sent = [];
});

describe("Declutter trade cards (slice 3)", () => {
  it("the seller accepts or declines an open trade offer; nothing shows with none", async () => {
    const { container, unmount } = show("seller");
    await waitFor(() => {
      expect(settled(client)).toBe(true);
      expect(container.querySelector("[data-trade-offers]")).toBeNull();
    });
    unmount();
    state.rows = [row({})];
    show("seller");
    // Walk 3 DS3-2: the first tap only asks (the cash offer's sheet), naming both items; "Not now" sends nothing.
    const accept = await screen.findByRole("button", { name: "Accept" });
    expect(accept.className).toContain("h-11");
    expect(screen.queryByRole("button", { name: "Accept trade" })).toBeNull();
    fireEvent.click(accept);
    const sheet = (id: string) => document.querySelector<HTMLElement>(`[data-confirm-sheet="${id}"]`)!;
    await waitFor(() => expect(sheet("accept-trade")).not.toBeNull());
    expect(within(sheet("accept-trade")).getByText("Trade your Lamp for their Chair?")).toBeTruthy();
    expect(state.sent).toEqual([]);
    fireEvent.click(within(sheet("accept-trade")).getByRole("button", { name: "Not now" }));
    // The sheet is gone AND the card's own Accept is the only one left to press.
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "Accept" })).toHaveLength(1);
      expect(document.querySelector('[data-confirm-sheet="accept-trade"]')).toBeNull();
    });
    expect(state.sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(sheet("accept-trade")).not.toBeNull());
    fireEvent.click(within(sheet("accept-trade")).getByRole("button", { name: "Accept" }));
    await waitFor(() => {
      expect(state.sent).toEqual([["t1", "accept"]]);
      expect(document.querySelector('[data-confirm-sheet="accept-trade"]')).toBeNull();
    });
    // Audit 11-10 F401: a sentence with the deadline, not "Answer: 119 hours left"; the no is an outlined button.
    expect(screen.getByText(`Answer · ${deadlineWords(later)}. No money changes hands.`)).toBeTruthy();
    expect(screen.queryByText(/Answer:/)).toBeNull();
    const decline = screen.getByRole("button", { name: "Say no" });
    expect(decline.className).toContain("border");
    expect(decline.className).toContain("h-11");
    fireEvent.click(decline);
    await waitFor(() => expect(sheet("decline-trade")).not.toBeNull());
    expect(within(sheet("decline-trade")).getByText("Say no to this trade?")).toBeTruthy();
    expect(state.sent).toEqual([["t1", "accept"]]);
    fireEvent.click(within(sheet("decline-trade")).getByRole("button", { name: "Say no" }));
    await waitFor(() => expect(state.sent).toEqual([["t1", "accept"], ["t1", "decline"]]));
    expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull();
    // The seller gives their own listing and gets the buyer's.
    expect(screen.getByText("You give").parentElement?.textContent).toContain("Lamp");
    expect(screen.getByText("You get").parentElement?.textContent).toContain("Chair");
  });

  it("the buyer takes back an open offer and can't answer it; a closed one says what became of it", async () => {
    state.rows = [row({})];
    const { unmount } = show("buyer");
    fireEvent.click(await screen.findByRole("button", { name: "Take it back" }));
    // DEC-110: it asks first.
    const sheet = (id: string) => document.querySelector<HTMLElement>(`[data-confirm-sheet="${id}"]`)!;
    await waitFor(() => expect(sheet("withdraw-trade")).not.toBeNull());
    expect(state.sent).toEqual([]);
    fireEvent.click(within(sheet("withdraw-trade")).getByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(state.sent).toEqual([["t1", "withdraw"]]));
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    unmount();
    state.rows = [row({ status: "declined" })];
    show("buyer");
    expect(await screen.findByText(/Declined\. Nothing changed hands\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull();
  });

  it("an accepted trade points to the pickup only while the member's own line waits for it", async () => {
    state.rows = [row({ id: "a", status: "accepted", my_line_status: "in_cart" }), row({ id: "b", status: "accepted", my_line_status: "paid" })];
    const { container } = show("seller");
    await screen.findAllByText(/Accepted\./);
    const links = container.querySelectorAll("[data-trade-pickup]");
    expect(links.length).toBe(1);
    expect(links[0].closest("[data-trade-card]")?.getAttribute("data-trade-card")).toBe("a");
  });

  it("F360c: the accepted trade's link opens the cart's trade checkout and focuses it", async () => {
    state.rows = [row({ id: "a", status: "accepted", my_line_status: "in_cart" })];
    const { container } = show("seller");
    // The seller gets the buyer's chair; the cart's trade checkout holds it (DeclutterTradeViews' markers).
    const box = document.createElement("section");
    box.setAttribute("data-checkout-seller", "u-buyer");
    box.setAttribute("data-checkout-kind", "trade");
    box.innerHTML = `<ul><li data-cart-line="" data-cart-item="${chair.id}">Chair</li></ul>`;
    document.body.appendChild(box);
    const link = await screen.findByText("Choose how I'll pick it up");
    expect(link.closest("[data-trade-card]")).toBe(container.querySelector('[data-trade-card="a"]'));
    fireEvent.click(link);
    expect(document.activeElement).toBe(box);
    box.remove();
  });

  // Trades audit 11-08 #10: both trade cards open the trade's one existing order chat (?order_talk=, DeclutterPage).
  // Area 06b M7 (design audit 11-18): once THIS side's line is checked out (paid), its order card carries the chat
  // button, so the trade card shows none (the seller saw "Message" twice); before that the trade card has it.
  it("both trade cards open the trade's one order chat once a side has checked out; none before, none beside the order card", async () => {
    state.rows = [row({ id: "a", status: "accepted", my_line_status: "in_cart", talk_order_id: null }),
      row({ id: "b", status: "accepted", my_line_status: "in_cart", talk_order_id: "order-1" }),
      row({ id: "c", status: "accepted", my_line_status: "paid", talk_order_id: "order-2" })];
    for (const side of ["seller", "buyer"] as const) {
      const r = render(
        <QueryClientProvider client={(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
          <MemoryRouter initialEntries={["/declutter?tab=selling"]}>
            <TradeOffersSection side={side} userId="u1" />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const buttons = await screen.findAllByRole("button", { name: "Message about the trade" });
      expect(buttons).toHaveLength(1);
      expect(buttons[0].closest("[data-trade-card]")?.getAttribute("data-trade-card")).toBe("b");
      fireEvent.click(buttons[0]);
      expect(screen.getByTestId("where").textContent).toBe("?tab=selling&order_talk=order-1");
      r.unmount();
    }
  });

  it("the chat is the checked-out line's order, the wanted item's first, and only on an accepted or done trade", async () => {
    const { fetchMyTrades } = await vi.importActual<typeof import("@/lib/declutter/trades")>("@/lib/declutter/trades");
    const line = (status: string, order_id: string | null) => ({ status, order_id });
    const base = { id: "t", respond_by: later, created_at: later, item: lamp, offered: chair };
    supa.rows = [
      { ...base, id: "both", status: "accepted", buyer_line: line("paid", "o-want"), seller_line: line("paid", "o-offered") },
      { ...base, id: "second", status: "accepted", buyer_line: line("in_cart", null), seller_line: line("paid", "o-offered") },
      { ...base, id: "none", status: "accepted", buyer_line: line("in_cart", null), seller_line: line("in_cart", null) },
      { ...base, id: "ended", status: "lapsed", buyer_line: line("missed", "o-old"), seller_line: line("paid", "o-old2") },
      { ...base, id: "open", status: "open", buyer_line: null, seller_line: null },
    ];
    const got = await fetchMyTrades("seller", "u1");
    expect(Object.fromEntries(got.map((t) => [t.id, t.talk_order_id]))).toEqual({ both: "o-want", second: "o-offered", none: null, ended: null, open: null });
    expect(supa.select).toMatch(/buyer_line:declutter_cart_items!declutter_swap_offers_buyer_line_id_fkey\(status, order_id\)/);
  });

  // F356 follow-up (owner 11-11 "everywhere"; lead: the trade list counts): the seller's trade card names the trader as
  // first name + last initial, from the server; the buyer's card never names anyone new, and never asks for names.
  // @mutate src/lib/declutter/trades.ts |   const names = side === "seller" && rows.length > 0 ? await fetchTradeBuyerNames() : new Map<string, string>(); |   const names = new Map<string, string>();
  // @mutate src/components/declutter/DeclutterTradeOffers.tsx |       {t.my_side === "seller" && t.buyer_display && <p | {t.buyer_display && <p
  it("F356 follow-up: the seller's trade card says From Ann S.; the buyer's names nobody", async () => {
    const { fetchMyTrades } = await vi.importActual<typeof import("@/lib/declutter/trades")>("@/lib/declutter/trades");
    const base = { respond_by: later, created_at: later, item: lamp, offered: chair, buyer_line: null, seller_line: null, status: "open" };
    supa.rows = [{ ...base, id: "a" }, { ...base, id: "b" }];
    supa.names = [{ swap_id: "a", buyer_display: "Ann S." }, { swap_id: "b", buyer_display: null }];
    supa.rpcs = [];
    const seller = await fetchMyTrades("seller", "u1");
    expect(Object.fromEntries(seller.map((t) => [t.id, t.buyer_display]))).toEqual({ a: "Ann S.", b: null });
    expect(supa.rpcs).toEqual(["declutter_my_trade_buyer_names"]);
    supa.rpcs = [];
    const buyer = await fetchMyTrades("buyer", "u1");
    expect(buyer.map((t) => t.buyer_display)).toEqual([null, null]);
    expect(supa.rpcs).toEqual([]);

    state.rows = [row({ id: "a", buyer_display: "Ann S." })];
    const r = show("seller");
    expect((await screen.findByText("From Ann S.")).closest("[data-trade-card]")?.getAttribute("data-trade-card")).toBe("a");
    r.unmount();
    show("buyer");
    await waitFor(() => expect(settled(client)).toBe(true));
    expect(document.querySelector("[data-trade-card]")).not.toBeNull();
    expect(screen.queryByText(/^From /)).toBeNull();
  });

  it("Selling's To answer counts the open trade offers, and both tabs show the section", () => {
    const views = src("src/components/declutter/DeclutterMineViews.tsx") + src("src/components/declutter/DeclutterBuyingViews.tsx");
    expect(views).toMatch(/\+ bundleAsks \+ tradeAsks \+ freeAsks\.length;/);
    expect(views).toMatch(/const tradeAsks = useTradeOffersToAnswer\(userId\)/);
    expect(views).toMatch(/<TradeOffersSection side="seller" userId=\{userId\} \/>/);
    expect(views).toMatch(/<TradeOffersSection side="buyer" userId=\{user\?\.id \?\? null\}[^>]*\/>/);
    const cards = src("src/components/declutter/DeclutterTradeOffers.tsx");
    expect(cards).toMatch(/\.filter\(\(t\) => t\.status === "open" && new Date\(t\.respond_by\)\.getTime\(\) > now\)\.length/);
  });

  it("each side reads its OWN line (the seller gets the buyer's item on seller_line)", async () => {
    const lib = src("src/lib/declutter/trades.ts");
    expect(lib).toMatch(/my_line_status: \(side === "seller" \? seller_line : buyer_line\)\?\.status \?\? null/);
    const n = (lib.match(/declutter_swap_offers_[a-z_]+_fkey/g) ?? []).length;
    expect(n).toBeGreaterThan(3);
  });

  it("every respond_swap refusal has words", async () => {
    const { rpcErrorMessage } = await import("@/lib/declutter/tradeErrors");
    for (const code of ["trade_not_open", "trade_expired", "trade_not_found", "invalid_action", "item_not_available"]) {
      expect(rpcErrorMessage("declutter_respond_swap", new Error(code)), code).toBeTruthy();
    }
  });
});

describe("Area 06 L8/L9: finished and ended trades", () => {
  beforeEach(() => { state.rows = []; state.sent = []; });
  it("a completed trade reads You gave / You got; a lapsed one sits below the open one", async () => {
    const past = new Date(Date.now() - 3_600_000).toISOString();
    state.rows = [row({ id: "lapsed", respond_by: past }), row({ id: "done", status: "completed" }), row({ id: "open" })];
    show("seller");
    await screen.findByText("You gave");
    expect(screen.getByText("You got")).toBeTruthy();
    const order = [...document.querySelectorAll("[data-trade-card]")].map((e) => e.getAttribute("data-trade-card"));
    expect(order.length).toBeGreaterThan(2);
    expect(order[0]).toBe("open");
    expect(order.indexOf("lapsed")).toBeGreaterThan(order.indexOf("open"));
  });
});

describe("FTUD-164 FTUD-165 FTUD-166: judging a trade, both pickups, seller history", () => {
  it("FTUD-166: Selling reads open and accepted trades plus everything from the last 7 days; Buying keeps its 7 days", async () => {
    // TRADE_HISTORY_DAYS is file-local (deadcode ratchet, 1bf6c37322): the 7 days are read from the filter it builds.
    const { fetchMyTrades } = await vi.importActual<typeof import("@/lib/declutter/trades")>("@/lib/declutter/trades");
    supa.rows = [];
    supa.filters = [];
    const before = Date.now();
    await fetchMyTrades("seller", "u1");
    const f = supa.filters.find((x) => x.startsWith("or:")) ?? "";
    expect(f).toMatch(/^or:status\.in\.\(open,accepted\),created_at\.gte\./);
    const since = Date.parse(f.replace(/^.*created_at\.gte\./, ""));
    expect(Math.abs(before - since - 7 * 86_400_000)).toBeLessThan(60_000);
    expect(supa.filters.some((x) => x.startsWith("in:status"))).toBe(false);
    supa.filters = [];
    await fetchMyTrades("buyer", "u1");
    expect(supa.filters.some((x) => x.startsWith("gte:created_at:"))).toBe(true);
  });

  it("FTUD-166: a finished trade stays on Selling with what became of it", async () => {
    state.rows = [row({ id: "done", status: "completed" }), row({ id: "no", status: "declined" })];
    show("seller");
    expect(await screen.findByText("Done. You both have your items.")).toBeTruthy();
    expect(screen.getByText("Declined. Nothing changed hands.")).toBeTruthy();
  });

  it("FTUD-164: the seller's card shows the offered item's photo, condition and distance; the buyer's does not", async () => {
    const { fetchMyTrades } = await vi.importActual<typeof import("@/lib/declutter/trades")>("@/lib/declutter/trades");
    supa.rows = [];
    await fetchMyTrades("seller", "u1");
    expect(supa.select).toContain("offered:declutter_items!declutter_swap_offers_offered_item_id_fkey(id, title, current_price_cents, condition_stars, area_label, area_lat, area_lng, photos:declutter_item_photos(storage_path, position))");
    expect(supa.select).toContain("item:declutter_items!declutter_swap_offers_item_id_fkey(id, title, current_price_cents, status, area_lat, area_lng)");
    const offered = { ...chair, condition_stars: 4, area_label: "Lafayette", area_lat: 30.2241, area_lng: -92.0198, photos: [{ storage_path: "u/b.jpg", position: 1 }, { storage_path: "u/a.jpg", position: 0 }] };
    const mine = { ...lamp, area_lat: 30.2241, area_lng: -92.1198 };
    state.rows = [row({ id: "a", item: mine, offered })];
    const r = show("seller");
    const facts = await screen.findByText(/^Lightly used · About \d+ mi away$/);
    expect(facts.closest("[data-trade-card]")?.getAttribute("data-trade-card")).toBe("a");
    const img = document.querySelector("[data-trade-photo]") as HTMLImageElement;
    expect(img.getAttribute("src")).toContain("u/a.jpg");
    // DA-15: the photo sits on the category placeholder, so a photo-less offer is never a blank gap.
    expect(img.closest("[data-trade-tile]")?.querySelector("[data-photo-placeholder], svg")).not.toBeNull();
    r.unmount();
    show("buyer");
    await waitFor(() => expect(document.querySelector("[data-trade-card]")).not.toBeNull());
    expect(document.querySelector("[data-trade-facts]")).toBeNull();
    expect(document.querySelector("[data-trade-photo]")).toBeNull();
    expect(document.querySelector("[data-trade-tile]")).toBeNull();
  });

  it("FTUD-165: an accepted trade shows one timeline for both pickups, and never says cart", async () => {
    const { fetchMyTrades } = await vi.importActual<typeof import("@/lib/declutter/trades")>("@/lib/declutter/trades");
    supa.rows = [{ id: "a", status: "accepted", respond_by: later, created_at: later, item: lamp, offered: chair, buyer_line: { status: "paid", order_id: "o1" }, seller_line: { status: "in_cart", order_id: null } }];
    const [seller] = await fetchMyTrades("seller", "u1");
    expect([seller.my_line_status, seller.their_line_status]).toEqual(["in_cart", "paid"]);
    state.rows = [row({ id: "a", status: "accepted", my_line_status: "in_cart", their_line_status: "paid" })];
    show("seller");
    const tl = await waitFor(() => {
      const el = document.querySelector("[data-trade-timeline]");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(within(tl).getByText("You: choose how you'll pick up Chair within 48 hours.")).toBeTruthy();
    expect(within(tl).getByText("Them: their pickup of Lamp is set.")).toBeTruthy();
    const card = document.querySelector('[data-trade-card="a"]') as HTMLElement;
    expect(card.textContent).not.toMatch(/cart/i);
    const { enDeclSell } = await import("@/lib/i18n/enDeclSell");
    const { esDeclSell } = await import("@/lib/i18n/esDeclSell");
    for (const k of ["dsl.tr.accepted", "dsl.tr.acceptBody", "dsl.tr.goToCart"] as const) {
      expect(enDeclSell[k]).not.toMatch(/cart/i);
      expect(esDeclSell[k]).not.toMatch(/carrito/i);
    }
  });

  // DEC-367: a paused listing keeps its trade offers (the seller can still say no), but the server accepts only while
  // it is on sale, so the card says how instead of an Accept that is refused; the read brings the item's status.
  // @mutate src/components/declutter/DeclutterTradeOffers.tsx |           {t.item?.status === "paused" |           {false
  // @mutate src/lib/declutter/trades.ts | (id, title, current_price_cents, status, area_lat, area_lng) | (id, title, current_price_cents, area_lat, area_lng)
  it("DEC-367: a trade offer on a paused listing has Say no and how to accept, not an Accept that is refused", async () => {
    state.rows = [row({ id: "p", item: { ...lamp, status: "paused" } }), row({ id: "l", item: { ...lamp, status: "live" } })];
    const { container } = show("seller");
    await waitFor(() => expect(container.querySelectorAll("[data-trade-card]").length).toBe(2));
    const paused = container.querySelector('[data-trade-card="p"]') as HTMLElement;
    const live = container.querySelector('[data-trade-card="l"]') as HTMLElement;
    expect(paused.querySelector("[data-trade-accept]")).toBeNull();
    expect(paused.querySelector("[data-trade-decline]")).not.toBeNull();
    expect(within(paused).getByText("Your listing is paused. Put it back on sale to accept.")).toBeTruthy();
    expect(live.querySelector("[data-trade-accept]")).not.toBeNull();
    expect(live.querySelector("[data-trade-paused]")).toBeNull();
    expect(src("src/lib/declutter/trades.ts")).toContain("item:declutter_items!declutter_swap_offers_item_id_fkey(id, title, current_price_cents, status, area_lat, area_lng)");
  });
});
