/**
 * Fix queue 12-03, packet Q1-24, SHO-353: services done at the buyer's place never collected an address (only carpet or
 * furniture cleaning could be at the buyer's place). Now:
 *   - SQL (20261207114756): shops_set_item_at_buyer takes any service; the line snapshot freezes at_buyer for any service
 *     line; the CHECK is (NOT at_buyer OR kind = 'service'); shops_shop_items reads at_buyer for any service. PGlite:
 *     src/test/pglite/shopsServiceAtBuyerEveryService.pglite.mjs (applied 3x: 23 PASS; NEW_MIGRATION=skip: 7 FAIL).
 *   - shop-checkout: any at_buyer service needs the work address (src/test/fixQueue1203/q1-24.edge.test.ts).
 *   - The item editor asks "Where do you do this work?" for every service, a new item too (yard, home, trade, pet and
 *     event work start at the buyer's place), and saves a new item's answer right after its first save.
 *   - The order card never says "Pick up at" for a service done at the shop: it says "Work done at".
 *
 * @mutate src/components/shops/ShopItemEditor.tsx |       {!id && d.kind === "service" && <ShopItemWhere | {false && d.kind === "service" && <ShopItemWhere
 * @mutate src/components/shops/ShopItemEditor.tsx |       if (!id && sent.kind === "service" && (newAtBuyer ?? defaultAtBuyer(sent.subtype))) { |       if (false) {
 * @mutate src/components/shops/ShopOrderCard.tsx | <PickupAddress orderId={order.id} service={isServiceOrder(order)} /> | <PickupAddress orderId={order.id} />
 * @mutate supabase/migrations/20261207114756_shops_service_at_buyer_every_service.sql |   IF p_at_buyer IS NULL OR (p_at_buyer AND v_item.kind IS DISTINCT FROM 'service') THEN |   IF p_at_buyer IS NULL OR (p_at_buyer AND v_item.subtype IS DISTINCT FROM 'fabric_cleaning') THEN
 */
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { latestFunctionDefs } from "@/test/helpers/rpcErrorInventory";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import type { ShopItem } from "@/lib/shops/items";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const api = vi.hoisted(() => ({
  fetchCottageStatus: vi.fn(),
  fetchMyItemReview: vi.fn(),
  createShopItem: vi.fn(),
  updateShopItem: vi.fn(),
  setShopItemAtBuyer: vi.fn(),
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...api }));
const orders = vi.hoisted(() => ({ fetchOrderPickupAddress: vi.fn() }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...orders }));

import ShopItemEditor from "@/components/shops/ShopItemEditor";
import { ShopOrderCard } from "@/components/shops/ShopOrderCard";
import { AT_BUYER_BY_DEFAULT, defaultAtBuyer } from "@/components/shops/ShopItemWhere";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";

const ROOT = resolve(import.meta.dirname, "../../..");
const defs = latestFunctionDefs(resolve(ROOT, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.body ?? "").replace(/\s+/g, " ");
const WHERE = "Where do you do this work?";

const item = (over: Partial<ShopItem> = {}): ShopItem => ({
  id: "it1", kind: "service", subtype: "outdoor_work", status: "draft", title: "Front yard mowing", description: "Mow and edge.",
  price_cents: 4500, lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [], at_buyer: false, ...over,
});
function renderWith(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  orders.fetchOrderPickupAddress.mockReset();
  api.fetchCottageStatus.mockResolvedValue(null);
  api.fetchMyItemReview.mockResolvedValue(null);
  api.setShopItemAtBuyer.mockResolvedValue(undefined);
});
afterEach(() => cleanup());

describe("SHO-353: any service can be done at the buyer's place, and the address follows the order", () => {
  it("SHO-353: the newest SQL lets any service (and only a service) be at the buyer's place", () => {
    expect(body("shops_set_item_at_buyer")).toContain("IF p_at_buyer IS NULL OR (p_at_buyer AND v_item.kind IS DISTINCT FROM 'service') THEN RAISE EXCEPTION 'at_buyer_not_allowed'");
    // SHO-328: a custom line has no item, so its place comes from the shop's price; an item line still reads the item.
    expect(body("shop_order_line_snapshot_tax_kind")).toContain("NEW.at_buyer := COALESCE(NEW.kind = 'service' AND CASE WHEN NEW.item_id IS NULL");
    expect(body("shop_order_line_snapshot_tax_kind")).toContain("ELSE (SELECT i.at_buyer FROM public.shop_items i WHERE i.id = NEW.item_id) END, false)");
    expect(body("shops_shop_items")).toContain("'at_buyer', i.at_buyer AND i.kind = 'service'");
    for (const fn of ["shops_set_item_at_buyer", "shop_order_line_snapshot_tax_kind", "shops_shop_items"]) {
      expect(body(fn), fn).not.toContain("fabric_cleaning'");
    }
    // The constraint's newest statement, wherever it lives (SHO-159's 20261216121000 restated shops_shop_items, so the
    // file that adds the constraint is no longer the newest for every function it defines).
    const MIGS = resolve(ROOT, "supabase/migrations");
    const withCheck = readdirSync(MIGS).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /shop_order_lines_at_buyer_(?:fabric|service)/.test(blankSqlComments(readFileSync(resolve(MIGS, f), "utf8"))));
    expect(withCheck.length).toBeGreaterThan(1);
    const sql = blankSqlComments(readFileSync(resolve(MIGS, withCheck[withCheck.length - 1]), "utf8"));
    expect(sql).toMatch(/DROP CONSTRAINT IF EXISTS shop_order_lines_at_buyer_fabric;/);
    expect(sql).toMatch(/ADD CONSTRAINT shop_order_lines_at_buyer_service\s+CHECK \(NOT at_buyer OR kind = 'service'\);/);
    expect(SHOPS_ERROR_COPY.at_buyer_not_allowed).toBe("Only a service can be done at the buyer's place.");
  });

  it("SHO-353: a saved lawn-care item asks where the work is done and saves the answer", async () => {
    renderWith(<ShopItemEditor ownerId="u1" item={item({ status: "live" })} onCreated={() => {}} onDone={() => {}} />);
    const where = screen.getByLabelText(WHERE) as HTMLSelectElement;
    expect(where.value).toBe("shop");
    fireEvent.change(where, { target: { value: "buyer" } });
    await waitFor(() => expect(api.setShopItemAtBuyer).toHaveBeenCalledWith("it1", true));
  });

  it("SHO-353: a NEW yard-work item asks before its first save, starts at the buyer's place, and saves that after create", async () => {
    api.createShopItem.mockResolvedValue("new1");
    const created = vi.fn();
    renderWith(<ShopItemEditor ownerId="u1" item={null} onCreated={created} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("What kind of item"), { target: { value: "service" } });
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "outdoor_work" } });
    const where = screen.getByLabelText(WHERE) as HTMLSelectElement;
    expect(where.value).toBe("buyer");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Front yard mowing" } });
    // SHO-137: an empty price box is refused before the save (the server refuses a price under $1 too).
    fireEvent.change(screen.getByLabelText("Price for one booking ($)"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(api.setShopItemAtBuyer).toHaveBeenCalledWith("new1", true));
    await waitFor(() => expect(created).toHaveBeenCalledWith("new1", { kindPicked: true }));
  });

  it("SHO-353: a new item the owner set to 'At my place' saves nothing extra", async () => {
    api.createShopItem.mockResolvedValue("new2");
    const created = vi.fn();
    renderWith(<ShopItemEditor ownerId="u1" item={null} onCreated={created} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("What kind of item"), { target: { value: "service" } });
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "outdoor_work" } });
    fireEvent.change(screen.getByLabelText(WHERE), { target: { value: "shop" } });
    fireEvent.change(screen.getByLabelText("Price for one booking ($)"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(created).toHaveBeenCalledWith("new2", { kindPicked: true }));
    expect(api.setShopItemAtBuyer).not.toHaveBeenCalled();
  });

  it("SHO-353: home, trade, yard, pet and event work start at the buyer's place; others at the shop", () => {
    expect([...AT_BUYER_BY_DEFAULT]).toEqual(["home_service", "trade_work", "outdoor_work", "pet_care", "event_service"]);
    expect(defaultAtBuyer("beauty_service")).toBe(false);
    expect(defaultAtBuyer("fabric_cleaning")).toBe(false);
  });

  it("SHO-353: a service done at the shop says 'Work done at', never 'Pick up at'", async () => {
    orders.fetchOrderPickupAddress.mockResolvedValue({ line1: "705 W University Ave", line2: null, city: "Lafayette", state: "LA", postal_code: "70506" });
    const order = {
      id: "o1", buyer_id: "b1", seller_id: "s1", shop_id: "shop1", status: "accepted", items_cents: 2500, tax_cents: 0,
      setup_fee_cents: 0, setup_fee_state: null, captured_at: "2026-12-06T15:00:00Z", ready_date: "2026-12-09", fulfillment: "pickup",
      cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before",
      is_digital: false, note: null, decline_reason: null,
      shop_order_lines: [{ id: "l1", item_id: "it9", title: "Haircut", kind: "service", unit_cents: 2500, quantity: 1, line_cents: 2500, at_buyer: false }],
    } as unknown as ShopOrder;
    renderWith(<ul><ShopOrderCard order={order} side="buyer" heading="Bayou Cuts" /></ul>);
    const box = await screen.findByTestId("shop-order-pickup-address");
    expect(box.textContent).toContain("Work done at");
    expect(box.textContent).not.toContain("Pick up at");
  });

  it("SHO-353: the editor's new words are in English and Spanish and read like a person", () => {
    const keys = ["shb.edit.whereLabel", "shb.edit.whereShop", "shb.edit.whereBuyer", "shb.edit.whereHint"] as const;
    for (const k of keys) {
      expect(enShopsBrowse[k], k).toBeTruthy();
      expect(esShopsBrowse[k], k).toBeTruthy();
      expect(esShopsBrowse[k], k).not.toBe(enShopsBrowse[k]);
      for (const s of [enShopsBrowse[k], esShopsBrowse[k]]) expect(s, k).not.toMatch(/[—!]/);
    }
  });
});
