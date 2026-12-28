/**
 * SHO-504 (Shops deep audit): Shops money end to end, on prod with the shared
 * test accounts (Stripe TEST mode, 4242). Until this file no journey ever
 * drove a Shops order. Whichever shared account owns a shop is the seller; the
 * other is the buyer.
 *
 *   hold -> accept -> ready -> picked up -> payout   the buyer pays the hosted
 *              Checkout and the order lands 'held' (nothing captured); the shop
 *              accepts and the card is charged; the shop marks it ready; the
 *              buyer confirms pickup; the shop's payout row is made, due 24
 *              hours later, then brought forward by this run and sent.
 *   hold -> withdraw   the buyer withdraws before the shop answers: the order
 *              closes, never captured, and no refund row exists.
 *   accept -> free cancel   the buyer cancels inside the free window: the
 *              total less the card's own cost is refunded and the refund is sent.
 *   custom request -> price -> order -> accept   the buyer asks, the shop
 *              prices it, the buyer orders at that price, the shop accepts, and
 *              the buyer's free cancel refunds it.
 *
 * Each leg asserts both sides' bell rows by title.
 *
 * Left out on purpose: the shop's own cancel, a no-show and a late buyer
 * cancel put a strike or a card-fee debt on a shared account, and the 50%
 * deposit's second half is charged on Stripe's own page days later. Those are
 * proven in src/test/pglite/ and src/test/edge/.
 *
 * A live-mode Checkout is never paid (skipLivePay, owner 2026-09-27). Every leg
 * undoes an order it leaves open: a held one is withdrawn, a charged one is
 * cancelled while cancelling is free.
 *
 * @mutate-exempt Subject is deployed edge functions (shop-checkout, stripe-webhook, declutter-money), the Shops order RPCs and Stripe test-mode Checkout reached over REST
 */
import type { APIRequestContext } from "@playwright/test";
import {
  test,
  expect,
  getSession,
  payCheckoutUrlInChromium,
  rest,
  sessionsAvailable,
  skipUncovered,
  stripeModeFromCheckoutUrl,
  SUPABASE_URL,
  newUserContext,
  type Session,
} from "./fixtures";
import { serviceKey } from "./throwaway";
import { srFetch } from "../serviceRoleFetch";
import { skipLivePay } from "../prod-audit/fundedOpenJob";
import { assertHealthy as assertHealthyScreen, clearConsentGate, dismissChrome } from "../prod-audit/harness";

const avail = sessionsAvailable();
const RUN = Date.now().toString(36).slice(-6);
const DAY_MS = 86_400_000;
/** The statements a shop ticks for something it made (src/lib/shops/items.ts requiredStatements). */
const MADE_STATEMENTS = ["made_by_me", "new_not_used", "not_for_children", "not_skin_product", "not_banned"];

interface Terms {
  cancel_policy: string;
  ready_tap_cancel: boolean;
  paused: boolean;
  open_weekdays: number[];
  today: string;
  last_day: string;
  full_days: string[] | null;
}
interface Item {
  id: string;
  kind: string;
  subtype: string;
  status: string;
  title: string;
  lead_time_days: number | null;
  stock_count: number | null;
  at_buyer: boolean | null;
}
interface Refund { refund_cents: number; status: string; executed_at: string | null }
interface Order {
  id: string;
  status: string;
  close_reason: string | null;
  held_at: string | null;
  captured_at: string | null;
  handed_over_at: string | null;
  total_cents: number;
  handover_mode: string | null;
  payment_plan: string | null;
  shop_refunds: Refund | Refund[] | null;
}

async function readJson<T>(r: { ok(): boolean; status(): number; text(): Promise<string> }, what: string): Promise<T> {
  const text = await r.text();
  expect(r.ok(), `${what}: HTTP ${r.status()} ${text.slice(0, 300)}`).toBe(true);
  return (text ? JSON.parse(text) : null) as T;
}

async function rpc<T>(api: APIRequestContext, who: Session, name: string, data: Record<string, unknown> = {}): Promise<T> {
  return readJson<T>(await api.post(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { headers: rest(who), data }), name);
}

async function checkout<T>(api: APIRequestContext, who: Session, data: Record<string, unknown>): Promise<T> {
  return readJson<T>(
    await api.post(`${SUPABASE_URL}/functions/v1/shop-checkout`, { headers: rest(who), data, timeout: 60_000 }),
    `shop-checkout ${String(data.action)}`,
  );
}

async function readOrder(api: APIRequestContext, who: Session, id: string): Promise<Order> {
  const rows = await readJson<Order[]>(
    await api.get(
      `${SUPABASE_URL}/rest/v1/shop_orders?id=eq.${id}&select=id,status,close_reason,held_at,captured_at,handed_over_at,` +
        "total_cents,handover_mode,payment_plan,shop_refunds(refund_cents,status,executed_at)",
      { headers: rest(who) },
    ),
    "read the shop order",
  );
  expect(rows, `order ${id} is not readable by its own member`).toHaveLength(1);
  return rows[0];
}

const refundOf = (o: Order): Refund | null => (Array.isArray(o.shop_refunds) ? o.shop_refunds[0] : o.shop_refunds) ?? null;

async function waitForStatus(api: APIRequestContext, who: Session, id: string, status: string, timeout = 120_000): Promise<Order> {
  await expect
    .poll(async () => (await readOrder(api, who, id)).status, { timeout, intervals: [3_000], message: `order ${id} never became ${status}` })
    .toBe(status);
  return readOrder(api, who, id);
}

/** The bell row: `who` was told `title` since `since` (the member reads only their own rows). */
async function told(api: APIRequestContext, who: Session, title: string, since: string): Promise<void> {
  await expect
    .poll(async () => {
      const rows = await readJson<Array<{ title: string }>>(
        await api.get(
          `${SUPABASE_URL}/rest/v1/notifications?user_id=eq.${who.user.id}&created_at=gte.${encodeURIComponent(since)}&select=title`,
          { headers: rest(who) },
        ),
        "read the member's notices",
      );
      return rows.map((r) => r.title);
    }, { timeout: 90_000, intervals: [3_000], message: `no "${title}" notice arrived` })
    .toContain(title);
}

/** The first day the shop is open and not full, at least a week out, so the buyer's cancel is still free. */
function readyDate(terms: Terms, leadDays: number): string {
  const start = Date.parse(`${terms.today}T00:00:00Z`) + Math.max(7, leadDays + 3) * DAY_MS;
  for (let t = start; t <= Date.parse(`${terms.last_day}T00:00:00Z`); t += DAY_MS) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (terms.open_weekdays.includes(new Date(t).getUTCDay()) && !(terms.full_days ?? []).includes(iso)) return iso;
  }
  skipUncovered("Shops order not driven", "the test shop has no open day a week or more out");
}

test.describe("Shops money (SHO-504)", () => {
  test.skip(!avail.ok, avail.why);
  test.skip(({ browserName }) => browserName === "webkit", "REST + Stripe's hosted page, Chromium only (as 05-card-hold)");

  let buyer: Session;
  let seller: Session;
  let shopId = "";
  let gap = "";

  test.beforeAll(async ({ request }) => {
    const poster = await getSession(request, "poster");
    const helper = await getSession(request, "helper");
    for (const who of [poster, helper]) {
      if (!(await rpc<boolean>(request, who, "feature_enabled_for", { p_key: "shops" }))) {
        gap = "the shops switch is not on for the shared test accounts";
        return;
      }
    }
    const [posterShop, helperShop] = [
      await rpc<string | null>(request, poster, "shops_my_shop_id"),
      await rpc<string | null>(request, helper, "shops_my_shop_id"),
    ];
    if (!posterShop && !helperShop) {
      gap = "neither shared test account owns a shop";
      return;
    }
    [seller, buyer, shopId] = helperShop ? [helper, poster, helperShop] : [poster, helper, posterShop as string];
  });

  test.beforeEach(() => {
    if (gap) skipUncovered("Shops money not driven", gap);
  });

  async function shopTerms(api: APIRequestContext): Promise<Terms> {
    const terms = await rpc<Terms>(api, buyer, "shops_order_terms", { p_shop_id: shopId });
    if (terms.paused) skipUncovered("Shops order not driven", "the test shop is paused");
    return terms;
  }

  /** Something a buyer picks up: not a download, a rental or a visit to the buyer's home, in stock, with no option to choose and no preorder date. */
  async function pickItem(api: APIRequestContext): Promise<Item> {
    const items = await rpc<Item[]>(api, buyer, "shops_shop_items", { p_shop_id: shopId });
    const variants = await rpc<Array<{ item_id: string; variants?: unknown[] | null }>>(api, buyer, "shops_item_variants", { p_shop_id: shopId });
    const preorders = await rpc<Array<{ item_id: string }>>(api, buyer, "shops_item_preorders", { p_shop_id: shopId });
    const special = new Set([...(variants ?? []).filter((v) => v.variants?.length), ...(preorders ?? [])].map((x) => x.item_id));
    const item = items.find((i) =>
      i.status === "live" && !["digital", "rental", "service"].includes(i.kind) && !i.at_buyer && !special.has(i.id) &&
      (i.stock_count === null || i.stock_count > 0));
    if (!item) skipUncovered("Shops order not driven", "the test shop has no live pickup item in stock");
    return item;
  }

  const agreed = (t: Terms) => ({ cancel_policy: t.cancel_policy, ready_tap_cancel: t.ready_tap_cancel });

  /** Pays the order's Checkout page and waits for the hold: authorized, never captured. */
  async function payAndHold(api: APIRequestContext, page: { url: string; order_id: string }): Promise<Order> {
    const mode = stripeModeFromCheckoutUrl(page.url);
    if (mode !== "test") skipLivePay(`a Shops order Checkout in ${mode} mode is never paid`);
    await payCheckoutUrlInChromium(page.url);
    const held = await waitForStatus(api, buyer, page.order_id, "held");
    expect(held.held_at, "a held order carries when it was held").not.toBeNull();
    expect(held.captured_at, "the card was charged before the shop accepted").toBeNull();
    return held;
  }

  async function sendOrder(api: APIRequestContext, label: string): Promise<{ url: string; order_id: string }> {
    const terms = await shopTerms(api);
    const item = await pickItem(api);
    return checkout(api, buyer, {
      action: "order", shop_id: shopId, lines: [{ item_id: item.id, quantity: 1 }], ready_date: readyDate(terms, item.lead_time_days ?? 0),
      note: `E2E Shops money ${label} ${RUN}`, terms: agreed(terms), native: false,
    });
  }

  async function acceptAndCharge(api: APIRequestContext, orderId: string): Promise<Order> {
    const answer = await checkout<{ accepted?: boolean }>(api, seller, { action: "accept", order_id: orderId });
    expect(answer.accepted, "the shop's accept did not go through").toBe(true);
    await expect
      .poll(async () => (await readOrder(api, buyer, orderId)).captured_at, { timeout: 120_000, intervals: [3_000], message: "the accepted order was never charged" })
      .not.toBeNull();
    const order = await readOrder(api, buyer, orderId);
    expect(order.status).toBe("accepted");
    return order;
  }

  /** Free buyer cancel: everything back but what the card itself cost (spec L41, the shop never pays it), and the refund actually sent. */
  async function cancelFree(api: APIRequestContext, order: Order): Promise<void> {
    const quote = await rpc<{ can_cancel: boolean; free: boolean; paid_cents: number; refund_cents: number; kept_cents: number }>(api, buyer, "shops_order_cancel_quote", { p_order_id: order.id });
    expect(quote, "a cancel a week ahead should be free").toMatchObject({ can_cancel: true, free: true, paid_cents: order.total_cents });
    expect(quote.refund_cents + quote.kept_cents, "the refund and what is kept are not the whole total").toBe(order.total_cents);
    // The card's own cost on the order: 2.9% + 30c, up to 4.4% + 30c for a card from abroad, and that cost's sales tax
    // (under 12% anywhere in Louisiana). More kept than that is a fee nobody agreed to; nothing kept is the old rule.
    expect(quote.kept_cents, "a free cancel kept nothing: the card cost is the buyer's (spec L41)").toBeGreaterThan(0);
    expect(quote.kept_cents, "a free cancel kept more than the card cost").toBeLessThanOrEqual(Math.ceil((order.total_cents * 0.044 + 30) * 1.12));
    await checkout(api, buyer, { action: "buyer_cancel", order_id: order.id, expect: "free" });
    const closed = await waitForStatus(api, buyer, order.id, "refunded");
    expect(closed.close_reason).toBe("buyer_cancelled_free");
    await expect
      .poll(async () => refundOf(await readOrder(api, buyer, order.id))?.executed_at ?? null, { timeout: 14 * 60_000, intervals: [5_000, 30_000], message: "the refund was never sent" })
      .not.toBeNull();
    expect(refundOf(await readOrder(api, buyer, order.id))?.refund_cents, "the refund sent is not the one the buyer was quoted").toBe(quote.refund_cents);
  }

  /**
   * The shop is paid 24 hours after the pickup (owner 2026-12-22), so a run can never sit and watch it happen. It checks
   * the wait is really there (the row is pending, and due a day after the handover), then moves its OWN order's payout
   * to now, as the Declutter payout proof does with its own hand-over, and watches declutter-money send it.
   */
  async function payoutWaitsThenArrives(api: APIRequestContext, orderId: string): Promise<void> {
    const key = serviceKey();
    if (!key) skipUncovered("Shops payout not proven", "SUPABASE_SERVICE_ROLE_KEY is not available: the run cannot read when its payout is due");
    const base = `${SUPABASE_URL}/rest/v1`;
    const sr = async <T,>(method: "GET" | "PATCH", path: string, data?: Record<string, unknown>): Promise<T> => {
      const r = await srFetch(key, method, `${base}/${path}`, { data, extra: { Prefer: "return=representation" } });
      return readJson<T>(r, `${method} ${path.split("?")[0]}`);
    };
    const [order] = await sr<Array<{ is_seed: boolean; handed_over_at: string; seller_id: string }>>("GET", `shop_orders?id=eq.${orderId}&select=is_seed,handed_over_at,seller_id`);
    expect(order, "this run's order is not a test order; its payout is left alone").toMatchObject({ is_seed: true, seller_id: seller.user.id });
    const read = async () => {
      const rows = await sr<Array<{ id: string; status: string; next_attempt_at: string }>>("GET", `shop_payouts?order_id=eq.${orderId}&select=id,status,next_attempt_at`);
      expect(rows, "a confirmed pickup owes the shop exactly one payout").toHaveLength(1);
      return rows[0];
    };
    const owed = await read();
    if (owed.status === "nothing_due") return; // a debt used it up: nothing is ever sent
    expect(owed.status, "the shop's payout went out before the buyer's 24 hours").toBe("pending");
    const waitHours = (Date.parse(owed.next_attempt_at) - Date.parse(order.handed_over_at)) / 3_600_000;
    expect(waitHours, "the shop's payout is not due 24 hours after the pickup").toBeGreaterThan(23.9);
    expect(waitHours, "the shop's payout waits longer than a day").toBeLessThan(24.6);

    const [bank] = await sr<Array<{ stripe_account_id: string | null; stripe_payouts_enabled: boolean | null }>>("GET", `profiles?user_id=eq.${seller.user.id}&select=stripe_account_id,stripe_payouts_enabled`);
    if (!bank?.stripe_account_id || !bank.stripe_payouts_enabled) {
      skipUncovered("Shops payout not proven", "the test shop belongs to a test account with no payout account, so its payout can never be sent. helper-e2e holds the one sanctioned TEST payout account (scripts/e2e/seatStripeAccounts.mjs): give that account a shop (scripts/e2e/seedHelperShop.mjs) and this leg pays it");
    }
    await sr("PATCH", `shop_payouts?id=eq.${owed.id}&order_id=eq.${orderId}&status=eq.pending`, { next_attempt_at: new Date().toISOString() });
    // declutter-money sends payouts every 10 minutes.
    await expect
      .poll(async () => (await read()).status, { timeout: 14 * 60_000, intervals: [30_000], message: "the shop's payout came due and was never sent" })
      .toBe("succeeded");
  }

  /** Leaves nothing open: a leg that failed half way withdraws or cancels its own order. Problems are reported, never thrown over the real failure. */
  async function undo(api: APIRequestContext, orderId: string | null): Promise<void> {
    if (!orderId) return;
    try {
      const { status, handed_over_at } = await readOrder(api, buyer, orderId);
      const data = status === "awaiting_hold" || status === "held" ? { action: "cancel", order_id: orderId }
        : status === "accepted" && !handed_over_at ? { action: "buyer_cancel", order_id: orderId, expect: "free" }
        : null;
      if (data) await checkout(api, buyer, data);
      test.info().annotations.push({ type: "cleanup", description: `order ${orderId}: ${status}${data ? `, then ${data.action}` : ""}` });
    } catch (err) {
      test.info().annotations.push({ type: "cleanup", description: `order ${orderId} may still be open: ${String(err).slice(0, 300)}` });
    }
  }

  test("hold -> accept -> ready -> picked up -> payout", async ({ request }) => {
    test.setTimeout(22 * 60_000);
    const since = new Date(Date.now() - 5_000).toISOString();
    let orderId: string | null = null;
    try {
      const page = await sendOrder(request, "pickup");
      orderId = page.order_id;
      const held = await payAndHold(request, page);
      await told(request, seller, "New order", since);
      await told(request, buyer, "Order sent", since);
      if (held.handover_mode === "porch") skipUncovered("Shops handover not driven", "a porch pickup needs the shop's photo uploaded first; the test shop hands over at the porch");

      await acceptAndCharge(request, orderId);
      await told(request, buyer, "Order accepted", since);

      await rpc(request, seller, "shops_mark_ready", { p_order_id: orderId, p_photo_path: null });
      await told(request, buyer, "Your order is ready", since);

      await rpc(request, buyer, "shops_confirm_pickup", { p_order_id: orderId });
      expect((await readOrder(request, buyer, orderId)).handed_over_at, "the confirmed pickup did not complete the order").not.toBeNull();
      await told(request, seller, "Order picked up", since);
      await told(request, buyer, "Enjoy your order", since);

      await payoutWaitsThenArrives(request, orderId);
    } finally {
      await undo(request, orderId);
    }
  });

  test("hold -> the buyer withdraws: never charged, never refunded", async ({ request }) => {
    test.setTimeout(8 * 60_000);
    const since = new Date(Date.now() - 5_000).toISOString();
    let orderId: string | null = null;
    try {
      const page = await sendOrder(request, "withdraw");
      orderId = page.order_id;
      await payAndHold(request, page);
      await checkout(request, buyer, { action: "cancel", order_id: orderId });
      const closed = await waitForStatus(request, buyer, orderId, "cancelled");
      expect(closed.captured_at, "a withdrawn order was charged").toBeNull();
      expect(refundOf(closed), "a hold that was let go wrote a refund").toBeNull();
      await told(request, seller, "Order withdrawn", since);
    } finally {
      await undo(request, orderId);
    }
  });

  test("accepted -> the buyer cancels in time: everything back but the card cost", async ({ request }) => {
    test.setTimeout(22 * 60_000);
    const since = new Date(Date.now() - 5_000).toISOString();
    let orderId: string | null = null;
    try {
      const page = await sendOrder(request, "cancel");
      orderId = page.order_id;
      await payAndHold(request, page);
      await cancelFree(request, await acceptAndCharge(request, orderId));
      await told(request, seller, "Order cancelled", since);
      await told(request, buyer, "Order cancelled", since);
    } finally {
      await undo(request, orderId);
    }
  });

  test("custom request -> price -> order -> accept", async ({ request }) => {
    test.setTimeout(24 * 60_000);
    const since = new Date(Date.now() - 5_000).toISOString();
    const terms = await shopTerms(request);
    const made = (await rpc<Item[]>(request, buyer, "shops_shop_items", { p_shop_id: shopId })).find((i) => i.kind === "made");
    if (!made) skipUncovered("Shops custom order not driven", "the test shop has no made item to take a type from");
    const shops = await readJson<Array<{ custom_orders: string }>>(
      // As the shop: a test shop's row is its owner's alone, so the buyer read none and the leg stopped on 'undefined'.
      await request.get(`${SUPABASE_URL}/rest/v1/shops?id=eq.${shopId}&select=custom_orders`, { headers: rest(seller) }),
      "read whether the shop takes custom orders",
    );
    if (shops[0]?.custom_orders !== "full_hold") {
      skipUncovered("Shops custom order not driven", `the test shop's custom orders are '${shops[0]?.custom_orders}', and this leg needs 'full_hold' (scripts/e2e/seedHelperShop.mjs)`);
    }

    let orderId: string | null = null;
    let requestId: string | null = null;
    try {
      requestId = await rpc<string>(request, buyer, "shops_send_custom_request", {
        p_shop_id: shopId, p_description: `E2E Shops money custom ${RUN}: a small wooden sign, plain letters.`, p_wanted_date: null,
      });
      await told(request, seller, "New custom order request", since);

      await rpc(request, seller, "shops_quote_custom_request", {
        p_request_id: requestId, p_quote_cents: 1500, p_note: null, p_subtype: made.subtype, p_statements: MADE_STATEMENTS, p_ready_from: null,
      });
      await told(request, buyer, "Your custom order has a price", since);

      const page = await checkout<{ url: string; order_id: string }>(request, buyer, {
        action: "order", shop_id: shopId, custom_request_id: requestId, ready_date: readyDate(terms, 0), note: null, terms: agreed(terms), native: false,
      });
      orderId = page.order_id;
      const held = await payAndHold(request, page);
      expect(held.payment_plan, "the custom order did not keep the shop's full-hold plan").toBe("full_hold");
      await told(request, seller, "New order", since);

      await cancelFree(request, await acceptAndCharge(request, orderId));
      await told(request, seller, "Order cancelled", since);
    } finally {
      await undo(request, orderId);
      if (requestId && !orderId) {
        const r = await request.post(`${SUPABASE_URL}/functions/v1/shop-checkout`, { headers: rest(buyer), data: { action: "close_request", request_id: requestId } });
        test.info().annotations.push({ type: "cleanup", description: `custom request ${requestId}: close answered HTTP ${r.status()}` });
      }
    }
  });

  /** SHO-514: every Shops screen on the REAL orders the legs above left behind (no mocks), read only.
   *  Each one is shot and must load, with nothing running off the side. */
  for (const desktop of [false, true]) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`Shops screens: ${desktop ? 1440 : 375} ${colorScheme}`, async ({ browser, request }, info) => {
        test.setTimeout(8 * 60_000);
        const items = await rpc<Item[]>(request, buyer, "shops_shop_items", { p_shop_id: shopId });
        const screens: Array<{ name: string; who: Session; url: string; lands?: string }> = [
          { name: "browse", who: buyer, url: "/shops" },
          { name: "shop", who: buyer, url: `/shops/${shopId}` },
          ...[...new Map(items.map((i) => [i.kind, i])).values()].map((i) => ({
            name: `item-${i.kind}`, who: buyer, url: `/shops/${shopId}?item=${i.id}`,
          })),
          { name: "buyer-orders", who: buyer, url: "/shops/orders" },
          { name: "own-shop", who: seller, url: `/shops/${shopId}` },
          { name: "edit-shop", who: seller, url: "/shops/mine" },
          // The old address of the Shops section's Shop tab (SHO-250): notices and emails still link to it.
          { name: "dashboard", who: seller, url: "/shops/dashboard", lands: "/shops?tab=shop" },
        ];
        for (const who of [buyer, seller]) {
          const ctx = await newUserContext(browser, who, { desktop });
          try {
            const page = await ctx.newPage();
            await page.setViewportSize(desktop ? { width: 1440, height: 900 } : { width: 375, height: 812 });
            await page.emulateMedia({ colorScheme });
            for (const screen of screens.filter((x) => x.who === who)) {
              await page.goto(screen.url, { waitUntil: "domcontentloaded" });
              await clearConsentGate(page);
              await dismissChrome(page);
              await expect(page.locator("h1").first(), `${screen.name}: no title`).toBeVisible({ timeout: 45_000 });
              const [path, query = ""] = (screen.lands ?? screen.url).split("?");
              await expect
                .poll(() => new URL(page.url()).pathname, { message: `${screen.name}: sent somewhere else`, timeout: 15_000 })
                .toBe(path);
              if (screen.lands) expect(new URL(page.url()).search, `${screen.name}: opened on the wrong tab`).toContain(query);
              await assertHealthyScreen(page, info, `shops-${screen.name}`);
            }
          } finally {
            await ctx.close();
          }
        }
      });
    }
  }
});
