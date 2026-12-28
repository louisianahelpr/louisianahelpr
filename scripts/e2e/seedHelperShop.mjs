#!/usr/bin/env node
/**
 * seedHelperShop: gives helper-e2e, the one test account with a payout account, a test shop, so the Shops money
 * journey (e2e/journeys/06-shops-money.spec.ts) can prove the last step: the shop is PAID.
 *
 * WHY (read-only SQL, 2026-12-27): the only test shop belongs to poster-e2e, which has no payout account, and its
 * custom orders are 'off'. So two of the journey's legs could never pass: "picked up -> payout" and "custom request ->
 * price -> order -> accept". The journey sells from the helper's shop whenever the helper has one, so no test changes.
 * poster-e2e's shop stays as it is.
 *
 * It opens the shop the way a member does, signed in as helper-e2e through the app's own doors (shops_save_my_shop,
 * _set_hours, _save_my_pickup_address, _set_custom_orders, _create_item, photos through shop-photo-check, _attest_item,
 * _publish_item). The server marks both rows is_seed from the account, so no real member ever sees them. No row is
 * written with the service role; the key only signs the account in.
 *
 *   node scripts/e2e/seedHelperShop.mjs            # says what it would do, writes nothing
 *   node scripts/e2e/seedHelperShop.mjs --apply    # does it (safe to run again: it only adds what is missing)
 *
 * Needs SUPABASE_SERVICE_ROLE_KEY (env or .env). It never touches Stripe.
 * Undo, as the helper: shops_set_paused(true), or Close shop in the app.
 * Guard: src/test/seedHelperShop.test.ts.
 */
import { pathToFileURL } from "node:url";
import { assertFreshCheckout } from "../lib/freshCheckout.mjs";
import { supabaseBase } from "../lib/apiBase.mjs";
import { DEFAULT_SUPABASE_URL, PUBLIC_ANON_KEY, mintAdminSession, resolveServiceKey } from "../lib/adminSession.mjs";
import { ACCOUNTS } from "../test-signin-link.mjs";

// A prod writer never runs from a stale checkout (entry only).
assertFreshCheckout(import.meta.url);

export const SHOP = Object.freeze({
  p_name: "Helpr Payout Test Shop",
  p_about: "A test shop for the automated checks.",
  p_category: "crafts_gifts",
  p_parishes_served: ["Lafayette"],
  p_area_label: "Lafayette",
  p_storefront: false,
  p_pin_lat: 30.22,
  p_pin_lng: -92.02,
  p_offers_selling: true,
  p_offers_quotes: false,
  p_sos_number: null,
});
/** Open every day, like poster-e2e's shop, so the journey always finds a day a week out. */
export const HOURS = Object.freeze([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "08:00", closes: "20:00" })));
export const ADDRESS = Object.freeze({ p_line1: "100 Audit Way", p_line2: null, p_city: "Lafayette", p_postal_code: "70501" });
/** No stock count, so a night's orders never use it up. */
export const ITEM = Object.freeze({
  p_kind: "made",
  p_subtype: "crafts",
  p_title: "Test wooden sign",
  p_description: "A small handmade sign for the automated checks.",
  p_price_cents: 500,
  p_lead_time_days: 0,
  p_stock_count: null,
});
/** shop_item_required_statements('made','crafts'). */
export const STATEMENTS = Object.freeze(["made_by_me", "new_not_used", "not_for_children", "not_skin_product", "not_banned"]);
export const PHOTOS_NEEDED = 3;
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Reads what helper-e2e's shop has, then adds only what is missing. Returns the steps taken (or, dry, that it would take). */
export async function seedHelperShop({ base, anonKey, token, userId, apply = false, fetchImpl = fetch, log = console.log }) {
  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
  const call = async (what, path, init = {}) => {
    const r = await fetchImpl(`${base}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    const text = await r.text();
    if (!r.ok) throw new Error(`${what}: HTTP ${r.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  const get = (what, path) => call(what, `/rest/v1/${path}`);
  const json = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const steps = [];
  /** One write. In a dry run it is only named. */
  const write = async (step, run) => {
    steps.push(step);
    log(`${apply ? "do" : "would do"}: ${step}`);
    return apply ? run() : null;
  };
  const rpc = (name, body = {}) => call(name, `/rest/v1/rpc/${name}`, json(body));

  // Only ever a test account that can be paid. Read as the member: their own row.
  const [me] = await get("read the account", `profiles?user_id=eq.${userId}&select=is_seed,stripe_payouts_enabled`);
  if (me?.is_seed !== true) throw new Error("refused: the account is not a test account (is_seed)");
  if (me.stripe_payouts_enabled !== true) throw new Error("refused: the account cannot be paid, so its shop would prove nothing");

  // By id: a member may not read shops.owner_id, so a filter on it is refused.
  const readShop = async () => {
    const id = await rpc("shops_my_shop_id");
    return id ? ((await get("read the shop", `shops?id=eq.${id}&select=id,custom_orders,is_seed,paused,closed_at`))[0] ?? null) : null;
  };
  let shop = await readShop();
  if (!shop || shop.closed_at) {
    await write("open the shop", () => rpc("shops_save_my_shop", SHOP));
    await write("set its hours (every day, 8 to 8)", () => rpc("shops_set_hours", { p_hours: HOURS }));
    await write("save its pickup address", () => rpc("shops_save_my_pickup_address", ADDRESS));
  }
  if (shop?.custom_orders !== "full_hold") await write("take custom orders, paid in full", () => rpc("shops_set_custom_orders", { p_mode: "full_hold" }));
  if (shop?.paused) await write("unpause it", () => rpc("shops_set_paused", { p_paused: false }));

  const items = shop ? await get("read its items", `shop_items?shop_id=eq.${shop.id}&title=eq.${encodeURIComponent(ITEM.p_title)}&select=id,status`) : [];
  if (!items.some((i) => i.status === "live")) {
    // A draft a stopped run left is finished, not listed twice.
    const itemId = items.find((i) => i.status === "draft")?.id ?? (await write("add the item", () => rpc("shops_create_item", ITEM)));
    const has = itemId ? (await get("read its photos", `shop_item_photos?item_id=eq.${itemId}&select=id`)).length : 0;
    for (let n = has; n < PHOTOS_NEEDED; n++) {
      await write(`add photo ${n + 1} of ${PHOTOS_NEEDED}`, async () => {
        const path = `${userId}/shop-items/${itemId}/${crypto.randomUUID()}.png`;
        await call("upload a photo", `/storage/v1/object/job-photos/${path}`, { method: "POST", headers: { "Content-Type": "image/png", "cache-control": "max-age=31536000" }, body: PNG_1PX });
        await call("check the photo", "/functions/v1/shop-photo-check", json({ path }));
        await rpc("shops_add_item_photo", { p_item_id: itemId, p_storage_path: path });
      });
    }
    await write("tick the maker's statements", () => rpc("shops_attest_item", { p_item_id: itemId, p_statements: STATEMENTS }));
    const status = await write("publish the item", () => rpc("shops_publish_item", { p_item_id: itemId }));
    if (apply && status !== "live") throw new Error(`the item was published as '${status}', not live: the journey cannot order it`);
  }
  if (apply) {
    shop = await readShop();
    if (!shop || shop.is_seed !== true || shop.custom_orders !== "full_hold") {
      throw new Error(`the shop reads back wrong: ${JSON.stringify(shop)}`);
    }
  }
  if (!steps.length) log("nothing to do: the shop is ready");
  return steps;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const serviceKey = resolveServiceKey();
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required (env or .env)");
  const { email, userId } = ACCOUNTS["helper-e2e"];
  const base = supabaseBase(DEFAULT_SUPABASE_URL);
  const session = await mintAdminSession({ email, serviceKey, supabaseUrl: base, anonKey: PUBLIC_ANON_KEY });
  if (session.user.id !== userId) throw new Error("refused: the session is not helper-e2e's");
  const steps = await seedHelperShop({ base, anonKey: PUBLIC_ANON_KEY, token: session.access_token, userId, apply });
  console.log(apply ? `done: ${steps.length} step(s)` : `dry run: ${steps.length} step(s) to do; run again with --apply`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`FAIL: ${e?.message ?? e}`);
    process.exit(1);
  });
}
