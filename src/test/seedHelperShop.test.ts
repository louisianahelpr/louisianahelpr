/**
 * scripts/e2e/seedHelperShop.mjs writes to prod as a test account, so what it may do is held here: a dry run writes
 * nothing, an account that is not a test account (or cannot be paid) is refused before any write, a second run adds
 * nothing, and an item that went to review instead of live is a failure, not a success.
 */
// @mutate scripts/e2e/seedHelperShop.mjs | return apply ? run() : null; | return run();
// @mutate scripts/e2e/seedHelperShop.mjs | if (me?.is_seed !== true) throw | if (me === null) throw
// @mutate scripts/e2e/seedHelperShop.mjs | `shops?id=eq.${id}& | `shops?owner_id=eq.${userId}&
// @mutate scripts/e2e/seedHelperShop.mjs | if (apply && status !== "live") throw | if (apply && status === "") throw
import { describe, expect, it } from "vitest";
import { ITEM, PHOTOS_NEEDED, STATEMENTS, seedHelperShop } from "../../scripts/e2e/seedHelperShop.mjs";

const UID = "11111111-2222-4333-8444-555555555555";
type Shop = { id: string; custom_orders: string; is_seed: boolean; paused: boolean; closed_at: string | null };

/** The doors the script knocks on, with the state each one leaves. */
function server({ seed = true, payable = true, publishAs = "live" } = {}) {
  const state = { shop: null as Shop | null, items: [] as { id: string; status: string }[], photos: 0, writes: [] as string[] };
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const path = String(url).replace("http://db.local", "");
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    // authenticated holds no SELECT on shops.owner_id (read on prod 2026-12-27): any use of it is refused.
    if (path.startsWith("/rest/v1/shops?") && path.includes("owner_id")) return new Response("permission denied for table shops", { status: 403 });
    if (path === "/rest/v1/rpc/shops_my_shop_id") return ok(state.shop?.id ?? null); // a read
    if ((init.method ?? "GET") === "GET") {
      if (path.startsWith("/rest/v1/profiles")) return ok([{ is_seed: seed, stripe_payouts_enabled: payable }]);
      if (path.startsWith("/rest/v1/shops?")) return ok(state.shop ? [state.shop] : []);
      if (path.startsWith("/rest/v1/shop_items?")) return ok(state.items);
      if (path.startsWith("/rest/v1/shop_item_photos?")) return ok(Array.from({ length: state.photos }, () => ({ id: "p" })));
      return new Response("unknown read", { status: 404 });
    }
    const name = path.replace("/rest/v1/rpc/", "").replace(/^\/storage\/v1\/object\/.*/, "upload").replace("/functions/v1/", "");
    state.writes.push(name);
    if (name === "shops_save_my_shop") state.shop = { id: "s1", custom_orders: "off", is_seed: seed, paused: false, closed_at: null };
    if (name === "shops_set_custom_orders") state.shop!.custom_orders = "full_hold";
    if (name === "shops_create_item") { state.items.push({ id: "i1", status: "draft" }); return ok("i1"); }
    if (name === "shops_add_item_photo") state.photos += 1;
    if (name === "shops_publish_item") { state.items[0].status = publishAs; return ok(publishAs); }
    return ok(null);
  }) as typeof fetch;
  const run = (apply: boolean) => seedHelperShop({ base: "http://db.local", anonKey: "k", token: "t", userId: UID, apply, fetchImpl, log: () => {} });
  return { state, run };
}

describe("seedHelperShop", () => {
  it("a dry run names every step and writes nothing", async () => {
    const { state, run } = server();
    const steps = await run(false);
    expect(steps.length).toBeGreaterThan(8);
    expect(state.writes).toEqual([]);
  });

  it("opens the shop, takes custom orders and lists one item with its photos and statements, in order", async () => {
    const { state, run } = server();
    await run(true);
    expect(state.writes).toEqual([
      "shops_save_my_shop", "shops_set_hours", "shops_save_my_pickup_address", "shops_set_custom_orders", "shops_create_item",
      ...Array.from({ length: PHOTOS_NEEDED }, () => ["upload", "shop-photo-check", "shops_add_item_photo"]).flat(),
      "shops_attest_item", "shops_publish_item",
    ]);
  });

  it("run again, it adds nothing", async () => {
    const { state, run } = server();
    await run(true);
    const before = state.writes.length;
    expect(await run(true)).toEqual([]);
    expect(state.writes.length).toBe(before);
  });

  it("refuses an account that is not a test account, or cannot be paid, before any write", async () => {
    for (const bad of [{ seed: false }, { payable: false }]) {
      const { state, run } = server(bad);
      await expect(run(true)).rejects.toThrow(/refused/);
      expect(state.writes).toEqual([]);
    }
  });

  it("an item held for review is a failure", async () => {
    await expect(server({ publishAs: "pending_review" }).run(true)).rejects.toThrow(/not live/);
  });

  it("the item's words stay clear of the shop's used-goods check, and the statements are the maker's five", () => {
    // shop_item_text_flag held "...used by the automated tests" on prod, 2026-12-27 (read-only).
    expect(`${ITEM.p_title} ${ITEM.p_description}`).not.toMatch(/\bused\b/i);
    expect(STATEMENTS).toHaveLength(5);
  });
});
