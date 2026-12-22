/**
 * SHO-484: a real Shops order, on the deployed backend, tells the right person at every step. One order between the two
 * shared test accounts on the Stripe-TEST test shop (20261114233422), Stripe TEST mode, card 4242:
 *
 *   request -> hold    the shop's bell row 'New order'
 *   accept  -> charge  the buyer's 'Order accepted'
 *   photo   -> ready   the buyer's 'Your order is ready'
 *   shop cancels       the buyer's 'Order cancelled by the shop' (and the money goes back, so nothing is left owed)
 *
 * Each row must have type shops_orders (the SQL proofs once stubbed the writer and proved a type nobody gets) and open
 * its order. Each step that emails must leave a notification_logs email row: 'sent', or 'suppressed' with the reason
 * test_recipient, which is what a test account's email is on purpose. Any other status fails.
 *
 * Shops is testers-only: with no Shops access, no open test shop or no orderable item, the run is announced uncovered.
 * The shop's cancel gives it a Shops strike, and three would close the test shop, so the strike of THIS order (only) is
 * lifted at the end. Followers are never told about a test shop's items by design (shop_items_tell_followers), so that
 * leg is announced uncovered.
 *
 * @mutate-exempt Subject is the deployed shop-checkout, stripe-webhook and email edge functions, the Shops RPCs and Stripe test-mode Checkout reached over REST; the vacuity gate never deploys either. The rows are pinned in src/test/pglite/shopsAcceptReminders.pglite.mjs, shopsOrders.pglite.mjs and shopsRefunds.pglite.mjs on the real notifier, held to it by src/test/shopsProofsUseTheRealNotifier.test.ts.
 */
import type { APIRequestContext } from "@playwright/test";
import {
  test,
  expect,
  getSession,
  rest,
  sessionsAvailable,
  skipUncovered,
  announceUncovered,
  payCheckoutUrlInChromium,
  stripeModeFromCheckoutUrl,
  SUPABASE_URL,
  ANON,
  type Session,
} from "./fixtures";
import { serviceKey } from "./throwaway";
import { srFetch } from "../serviceRoleFetch";
import { skipLivePay } from "../prod-audit/fundedOpenJob";

const avail = sessionsAvailable();
const NO_COVER = "Shops notices journey not run";

/** A 1px JPEG: the shop-handover bucket takes JPEG only. */
const READY_PHOTO = Buffer.from(
  "/9j/4AAQSkZJRgABAQAASABIAAD/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwAbGxsbGxsvGxsvQi8vL0JZQkJCQllwWVlZWVlwiHBwcHBwcIiIiIiIiIiIo6Ojo6Ojvr6+vr7V1dXV1dXV1dXV/9sAQwEhIyM2MjZdMjJd35d8l9/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f/90ABAAB/9oADAMBAAIRAxEAPwC3RRRWR6B//9k=",
  "base64",
);

type Item = { id: string; kind: string; status: string; lead_time_days: number | null; stock_count: number | null };
type Terms = {
  cancel_policy: string;
  ready_tap_cancel: boolean;
  paused: boolean;
  open_weekdays: number[];
  today: string;
  last_day: string;
  full_days: string[];
  closed_for_today?: boolean;
};
type Notice = { id: string; type: string; title: string; link: string | null };
type EmailLog = { status: string; error_message: string | null };

async function readJson<T>(r: { ok(): boolean; status(): number; text(): Promise<string> }, what: string): Promise<T> {
  const body = await r.text();
  expect(r.ok(), `${what}: HTTP ${r.status()} ${body.slice(0, 300)}`).toBe(true);
  return (body ? JSON.parse(body) : null) as T;
}

const rpc = async <T>(api: APIRequestContext, s: Session, fn: string, data: Record<string, unknown> = {}): Promise<T> =>
  readJson<T>(await api.post(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { headers: rest(s), data }), fn);

const checkout = async <T>(api: APIRequestContext, s: Session, data: Record<string, unknown>): Promise<T> =>
  readJson<T>(
    await api.post(`${SUPABASE_URL}/functions/v1/shop-checkout`, { headers: rest(s), data, timeout: 60_000 }),
    `shop-checkout ${String(data.action)}`,
  );

const orderStatus = async (api: APIRequestContext, s: Session, id: string): Promise<string> => {
  const rows = await readJson<{ status: string }[]>(
    await api.get(`${SUPABASE_URL}/rest/v1/shop_orders?id=eq.${id}&select=status`, { headers: rest(s) }),
    "read the order",
  );
  expect(rows.length, "the order must be readable by its own buyer and shop").toBe(1);
  return rows[0].status;
};

/** The first day the shop can take: past the item's lead time, on an open weekday, not full. */
function firstOpenDay(t: Terms, leadDays: number): string | null {
  const day = new Date(`${t.today}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + leadDays);
  for (let iso = day.toISOString().slice(0, 10); iso <= t.last_day; iso = day.toISOString().slice(0, 10)) {
    const open = t.open_weekdays.includes(day.getUTCDay()) && !(t.closed_for_today && iso === t.today);
    if (open && !t.full_days.includes(iso)) return iso;
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return null;
}

test.describe("a Shops order tells each side, by bell and by email", () => {
  test.skip(!avail.ok, avail.why);
  test.skip(({ browserName }) => browserName === "webkit", "REST and Stripe's hosted page, Chromium only");

  test("request, accept, ready and shop cancel each land as shops_orders with an email log row", async ({ request, journey }) => {
    test.setTimeout(10 * 60_000);
    const key = serviceKey();
    if (!key) {
      const why = "SUPABASE_SERVICE_ROLE_KEY is not available (env or .env): the email log cannot be read.";
      if (process.env.CI) throw new Error(why);
      skipUncovered(NO_COVER, why);
    }
    const people = [await getSession(request, "poster"), await getSession(request, "helper")];
    for (const s of people) {
      const on = await rpc<boolean>(request, s, "feature_enabled_for", { p_key: "shops" });
      if (!on) skipUncovered(NO_COVER, "Shops is not on for the shared test accounts");
    }

    const shops = [await rpc<string | null>(request, people[0], "shops_my_shop_id"), await rpc<string | null>(request, people[1], "shops_my_shop_id")];
    const at = shops.findIndex(Boolean);
    if (at < 0) skipUncovered(NO_COVER, "neither shared test account has an open test shop (20261114233422)");
    const shopId = shops[at]!;
    const seller = people[at];
    const buyer = people[1 - at];

    const terms = await rpc<Terms>(request, buyer, "shops_order_terms", { p_shop_id: shopId });
    if (terms.paused) skipUncovered(NO_COVER, "the test shop is paused");
    const items = await rpc<Item[]>(request, buyer, "shops_shop_items", { p_shop_id: shopId });
    // A thing picked up from the shop: a service has a time and an address, a download has no ready step.
    const item = items.find((i) => ["made", "home_food", "farm"].includes(i.kind) && i.status === "live" && i.stock_count !== 0);
    if (!item) skipUncovered(NO_COVER, "the test shop has no live item for pickup");
    const readyDate = firstOpenDay(terms, item!.lead_time_days ?? 0);
    if (!readyDate) skipUncovered(NO_COVER, "the test shop has no open day in the next 90");

    const startedAt = new Date().toISOString();
    let orderId = "";

    /** The newest bell row with this title that opens THIS order, for this person. */
    const expectNotice = async (who: Session, title: string, page: "/shops/orders" | "/shops/dashboard") => {
      let row: Notice | undefined;
      await expect
        .poll(
          async () => {
            const rows = await readJson<Notice[]>(
              await request.get(
                `${SUPABASE_URL}/rest/v1/notifications?user_id=eq.${who.user.id}&title=eq.${encodeURIComponent(title)}` +
                  `&created_at=gte.${encodeURIComponent(startedAt)}&select=id,type,title,link&order=created_at.desc`,
                { headers: rest(who) },
              ),
              `read the '${title}' notices`,
            );
            row = rows.find((n) => n.link?.includes(orderId));
            return Boolean(row);
          },
          { message: `no '${title}' notice for order ${orderId}`, timeout: 90_000, intervals: [2_000, 5_000] },
        )
        .toBe(true);
      expect(row!.type, `'${title}' must be filed under Shops orders`).toBe("shops_orders");
      expect(row!.link, `'${title}' must open its order`).toContain(page);
    };

    /** The email of that notice was sent, or held back only because the recipient is a test account. */
    const expectEmailLog = async (who: Session, subject: string) => {
      let logs: EmailLog[] = [];
      await expect
        .poll(
          async () => {
            const r = await srFetch(
              key!,
              "GET",
              `${SUPABASE_URL}/rest/v1/notification_logs?user_id=eq.${who.user.id}&channel=eq.email&subject=eq.${encodeURIComponent(subject)}` +
                `&created_at=gte.${encodeURIComponent(startedAt)}&select=status,error_message&order=created_at.desc`,
            );
            logs = await readJson<EmailLog[]>(r, `read the '${subject}' email log`);
            return logs.length;
          },
          { message: `no email log row for '${subject}'`, timeout: 120_000, intervals: [3_000, 6_000] },
        )
        .toBeGreaterThan(0);
      const [log] = logs;
      const heldBack = log.status === "suppressed" && log.error_message === "test_recipient";
      expect(log.status === "sent" || heldBack, `'${subject}' email: ${log.status} ${log.error_message ?? ""}`).toBe(true);
    };

    journey.cleanup("lift this order's Shops strike", async () => {
      if (!orderId) return;
      const r = await srFetch(key!, "PATCH", `${SUPABASE_URL}/rest/v1/shop_strikes?order_id=eq.${orderId}&removed_at=is.null`, {
        data: { removed_at: new Date().toISOString() },
      });
      if (!r.ok()) throw new Error(`HTTP ${r.status()} ${(await r.text()).slice(0, 200)}`);
    });
    // Runs first (LIFO): whatever step failed, the test order ends and its test money goes back.
    journey.cleanup("close the order", async () => {
      if (!orderId) return;
      const status = await orderStatus(request, buyer, orderId);
      if (status === "accepted") await checkout(request, seller, { action: "shop_cancel", order_id: orderId, reason: "" });
      else if (status === "held") await checkout(request, seller, { action: "decline", order_id: orderId });
      else if (status === "handed_over") throw new Error(`order ${orderId} is left ${status}`);
      // Anything else is closed, or an unpaid request the sweep closes by itself.
    });

    await test.step("the buyer asks, the card is held, the shop hears", async () => {
      const made = await checkout<{ url: string; order_id: string }>(request, buyer, {
        action: "order",
        shop_id: shopId,
        lines: [{ item_id: item!.id, quantity: 1 }],
        ready_date: readyDate,
        note: "",
        terms: { cancel_policy: terms.cancel_policy, ready_tap_cancel: terms.ready_tap_cancel },
      });
      orderId = made.order_id;
      const mode = stripeModeFromCheckoutUrl(made.url);
      // Never pay a live session (owner, 2026-09-27); no card was entered, so the unpaid request closes by itself.
      if (mode === "live") skipLivePay(`shops notices journey: shop-checkout minted a live session for order ${orderId}`);
      expect(mode, "the Checkout is not a Stripe TEST session, refusing to pay it").toBe("test");
      await payCheckoutUrlInChromium(made.url);
      await expect
        .poll(() => orderStatus(request, buyer, orderId), { message: "the hold must land", timeout: 120_000, intervals: [3_000] })
        .toBe("held");
      await expectNotice(seller, "New order", "/shops/dashboard");
      await expectEmailLog(seller, "New order");
    });

    await test.step("the shop accepts, the buyer hears", async () => {
      await checkout(request, seller, { action: "accept", order_id: orderId });
      await expect
        .poll(() => orderStatus(request, buyer, orderId), { message: "the order must be accepted", timeout: 90_000, intervals: [3_000] })
        .toBe("accepted");
      await expectNotice(buyer, "Order accepted", "/shops/orders");
      await expectEmailLog(buyer, "Order accepted");
    });

    await test.step("the shop's ready photo tells the buyer", async () => {
      const path = `${seller.user.id}/shops/handover/${orderId}/ready.jpg`;
      const up = await request.post(`${SUPABASE_URL}/storage/v1/object/shop-handover/${path}`, {
        headers: { apikey: ANON, Authorization: `Bearer ${seller.access_token}`, "Content-Type": "image/jpeg", "cache-control": "max-age=31536000" },
        data: READY_PHOTO,
      });
      expect(up.ok(), `ready photo upload: HTTP ${up.status()}`).toBe(true);
      await rpc(request, seller, "shops_mark_ready", { p_order_id: orderId, p_photo_path: path });
      await expectNotice(buyer, "Your order is ready", "/shops/orders");
      await expectEmailLog(buyer, "Your order is ready");
    });

    await test.step("the shop cancels, the buyer hears and gets the money back", async () => {
      await checkout(request, seller, { action: "shop_cancel", order_id: orderId, reason: "" });
      expect(await orderStatus(request, buyer, orderId)).toBe("refunded");
      await expectNotice(buyer, "Order cancelled by the shop", "/shops/orders");
      await expectEmailLog(buyer, "Order cancelled by the shop");
    });

    announceUncovered(
      "Shop follower notices",
      "a test account's shop never tells its followers by design (shop_items_tell_followers), so no shops_following row can be written here",
    );
  });
});
