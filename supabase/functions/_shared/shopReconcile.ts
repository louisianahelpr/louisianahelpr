// Shops money against Stripe (SHO-518), called by money-reconciliation.
//
// READ-ONLY, like its caller: `.select()` on the database; on Stripe only `retrieve`. It reports, it never repairs.
//
// Four questions, each asked of orders from the last SHOP_LOOKBACK_DAYS:
//   1. Did every order recorded as paid really take the money? The card is charged total_cents, less any gift card
//      part, plus the one-time setup fee when this order's charge carried it (setup_fee_state 'claimed'; 'put_back' is
//      a fee that was charged and later returned, so both amounts are right there). A half-now order is two charges:
//      deposit_cents, then balance_cents.
//   2. Does every payout marked sent have a Stripe transfer (or two, on a two-charge order) of the recorded amount?
//   3. Does every refund marked sent have a Stripe refund of the recorded amount that did not fail?
//   4. Does every order handed over more than 48 hours ago have a payout row at all? ('nothing_due' is a row.)
//
// Orders paid in Stripe TEST mode are skipped, not reported: test data never reaches the owner.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { scanAll, scanAllIn, scanDefect } from "./paginate.ts";
import { isTestObjectUnderLiveKey, logTestObjectUnderLiveKey } from "./stripeAccountUsable.ts";

const SHOP_LOOKBACK_DAYS = 35;
const SHOP_PAYOUT_GRACE_HOURS = 48;
/** Stripe reads in one run. Past it the run says how many it left, it never stays quiet. */
const MAX_SHOP_STRIPE_READS = 200;
const SHOP_STRIPE_BUDGET_MS = 8_000;
const SHOP_READ_CONCURRENCY = 5;

type ShopHit = { row_id: string; shop_order_id: string; is_seed: boolean } & Record<string, unknown>;
export type ShopReconcileResult = {
  chargeMismatch: ShopHit[];
  payoutMismatch: ShopHit[];
  refundMismatch: ShopHit[];
  payoutMissing: ShopHit[];
  notes: string[];
  caps: string[];
  scanned: { orders: number; payouts: number; refunds: number; stripe_reads: number };
};

type Order = {
  id: string; is_seed: boolean | null; payment_livemode: boolean | null; payment_plan: string | null;
  stripe_payment_intent_id: string | null; balance_payment_intent_id: string | null;
  total_cents: number; gift_cents: number | null; setup_fee_cents: number | null; setup_fee_state: string | null;
  deposit_cents: number | null; balance_cents: number | null;
  captured_at: string | null; balance_captured_at: string | null;
  status: string; handed_over_at: string | null;
};
type Payout = {
  id: string; order_id: string; is_seed: boolean | null; status: string; amount_cents: number;
  stripe_transfer_id: string | null; rest_transfer_id: string | null;
};
type Refund = { id: string; order_id: string; is_seed: boolean | null; refund_cents: number; gift_refund_cents?: number | null; stripe_refund_id: string | null };

const ORDER_COLS = "id, is_seed, payment_livemode, payment_plan, stripe_payment_intent_id, balance_payment_intent_id, total_cents, gift_cents, setup_fee_cents, setup_fee_state, deposit_cents, balance_cents, captured_at, balance_captured_at, status, handed_over_at";

/** What the order's first charge should have taken. More than one figure only where the row cannot say which. */
function expectedFirstCharge(o: Order): number[] {
  if (o.payment_plan === "deposit_50" && o.deposit_cents != null) return [Number(o.deposit_cents)];
  const card = Number(o.total_cents) - Number(o.gift_cents ?? 0);
  const fee = Number(o.setup_fee_cents ?? 0);
  if (o.setup_fee_state === "claimed") return [card + fee];
  if (o.setup_fee_state === "put_back") return [card, card + fee];
  return [card];
}

export async function reconcileShops(
  // deno-lint-ignore no-explicit-any
  admin: any,
  stripe: Stripe | null,
  opts: { includeSeed: boolean; nowMs: number },
): Promise<ShopReconcileResult> {
  const out: ShopReconcileResult = {
    chargeMismatch: [], payoutMismatch: [], refundMismatch: [], payoutMissing: [], notes: [], caps: [],
    scanned: { orders: 0, payouts: 0, refunds: 0, stripe_reads: 0 },
  };
  const since = new Date(opts.nowMs - SHOP_LOOKBACK_DAYS * 86_400_000).toISOString();
  const orderScan = await scanAll<Order>("shop_orders", (countOpt) => {
    const q = admin.from("shop_orders").select(ORDER_COLS, countOpt).gte("captured_at", since).order("id", { ascending: true });
    return opts.includeSeed ? q : q.eq("is_seed", false);
  });
  const orderCap = scanDefect("shop_orders", orderScan);
  if (orderCap) out.caps.push(orderCap);
  // Same filters again in code: a row this must not judge is never judged, whatever the read answered.
  const orders = orderScan.rows.filter((o) => o.captured_at != null && o.payment_livemode !== false && (opts.includeSeed || o.is_seed !== true));
  const byId = new Map(orders.map((o) => [o.id, o]));
  const ids = orders.map((o) => o.id);
  out.scanned.orders = orders.length;
  if (!ids.length) return out;

  const readMoney = async <T>(table: string, cols: string): Promise<{ rows: T[]; ok: boolean }> => {
    const res = await scanAllIn<T>(table, ids, (chunk, countOpt) =>
      admin.from(table).select(cols, countOpt).order("id", { ascending: true }).in("order_id", chunk));
    const cap = scanDefect(table, res);
    if (cap) out.caps.push(cap);
    return { rows: res.rows, ok: !cap };
  };
  const payouts = await readMoney<Payout>("shop_payouts", "id, order_id, is_seed, status, amount_cents, stripe_transfer_id, rest_transfer_id");
  const refundCols = "id, order_id, is_seed, status, refund_cents, gift_refund_cents, stripe_refund_id";
  const refunds = await readMoney<Refund & { status: string }>("shop_refunds", refundCols);
  const deliveryRefunds = await readMoney<Refund & { status: string }>("shop_delivery_refunds", refundCols);
  // SHO-301: part of the price given back by an admin.
  const partRefunds = await readMoney<Refund & { status: string }>("shop_refund_parts", refundCols);
  out.scanned.payouts = payouts.rows.length;
  out.scanned.refunds = refunds.rows.length + deliveryRefunds.rows.length + partRefunds.rows.length;

  const hit = (o: Order, rowId: string, extra: Record<string, unknown>): ShopHit =>
    ({ row_id: rowId, shop_order_id: o.id, is_seed: o.is_seed === true, ...extra });

  // 4. Needs no Stripe. Only when every payout row was read: a row we did not read is not a row that is missing.
  if (payouts.ok) {
    const paidOut = new Set(payouts.rows.map((p) => p.order_id));
    const due = opts.nowMs - SHOP_PAYOUT_GRACE_HOURS * 3_600_000;
    for (const o of orders) {
      const at = o.handed_over_at ? new Date(o.handed_over_at).getTime() : NaN;
      if (o.status === "handed_over" && at < due && !paidOut.has(o.id)) {
        out.payoutMissing.push(hit(o, o.id, { handed_over_at: o.handed_over_at }));
      }
    }
  }

  type Read = { run: () => Promise<void> };
  const reads: Read[] = [];
  const failures: string[] = [];
  /** The Stripe object, null when Stripe says it does not exist, undefined when nothing can be said about it. */
  const retrieve = async <T>(object: string, id: string, get: () => Promise<T>): Promise<T | null | undefined> => {
    try {
      const got = await get();
      out.scanned.stripe_reads++;
      return got;
    } catch (e) {
      // Never lost: "missing" is a finding, anything else lands in `failures`, which marks the run as degraded.
      if (isTestObjectUnderLiveKey(e)) {
        logTestObjectUnderLiveKey("money-reconciliation", { object, id, phase: "shops" });
        return undefined;
      }
      const err = e as { statusCode?: number; code?: string; message?: string };
      if (err?.statusCode === 404 || err?.code === "resource_missing") {
        out.scanned.stripe_reads++;
        return null;
      }
      failures.push(`${object} ${id}: ${err?.message ?? "no message"}`);
      return undefined;
    }
  };

  const checkCharge = (o: Order, piId: string | null, expected: number[], part: string) => {
    if (expected.every((c) => c === 0)) return;
    if (!piId) {
      out.chargeMismatch.push(hit(o, o.id, { part, expected_cents: expected, problem: "no payment recorded" }));
      return;
    }
    reads.push({
      run: async () => {
        const pi = await retrieve("payment_intent", piId, () => stripe!.paymentIntents.retrieve(piId));
        if (pi === undefined) return;
        if (pi?.status === "succeeded" && expected.includes(Number(pi.amount_received))) return;
        out.chargeMismatch.push(hit(o, o.id, {
          part, payment_intent: piId, expected_cents: expected,
          stripe_status: pi?.status ?? "missing", stripe_received_cents: pi?.amount_received ?? null,
        }));
      },
    });
  };
  for (const o of orders) {
    checkCharge(o, o.stripe_payment_intent_id, expectedFirstCharge(o), "first charge");
    if (o.balance_captured_at) checkCharge(o, o.balance_payment_intent_id, [Number(o.balance_cents ?? 0)], "rest of the price");
  }

  for (const p of payouts.rows) {
    const o = byId.get(p.order_id);
    if (!o || p.status !== "succeeded") continue;
    const legs = [p.stripe_transfer_id, p.rest_transfer_id].filter((x): x is string => !!x);
    reads.push({
      run: async () => {
        let sent = 0;
        const missing: string[] = [];
        for (const id of legs) {
          const t = await retrieve("transfer", id, () => stripe!.transfers.retrieve(id));
          if (t === undefined) return;
          if (t === null) missing.push(id);
          else sent += Number(t.amount ?? 0);
        }
        if (legs.length && !missing.length && sent === Number(p.amount_cents)) return;
        out.payoutMismatch.push(hit(o, p.id, {
          recorded_cents: p.amount_cents, stripe_sent_cents: sent, transfers: legs, missing_transfers: missing,
        }));
      },
    });
  }

  for (const [table, list] of [["shop_refunds", refunds.rows], ["shop_delivery_refunds", deliveryRefunds.rows], ["shop_refund_parts", partRefunds.rows]] as const) {
    for (const r of list) {
      const o = byId.get(r.order_id);
      if (!o || r.status !== "succeeded") continue;
      const id = r.stripe_refund_id;
      // SHO-307: the gift share went back to the buyer's gift balance; Stripe was only ever asked for the rest.
      const onCard = Number(r.refund_cents) - Number(r.gift_refund_cents ?? 0);
      if (!id) {
        if (onCard === 0) continue;
        out.refundMismatch.push(hit(o, r.id, { table, recorded_cents: r.refund_cents, problem: "no Stripe refund recorded" }));
        continue;
      }
      reads.push({
        run: async () => {
          const re = await retrieve("refund", id, () => stripe!.refunds.retrieve(id));
          if (re === undefined) return;
          // 'pending' is a refund on its way (bank payments take days); failed and canceled never arrive.
          const moving = re?.status === "succeeded" || re?.status === "pending";
          if (moving && Number(re?.amount) === onCard) return;
          out.refundMismatch.push(hit(o, r.id, {
            table, refund: id, recorded_cents: r.refund_cents,
            stripe_status: re?.status ?? "missing", stripe_refund_cents: re?.amount ?? null,
          }));
        },
      });
    }
  }

  if (!reads.length) return out;
  if (!stripe) {
    out.notes.push(`shops stripe check skipped: STRIPE_SECRET_KEY not set (${reads.length} shop charge(s), payout(s) and refund(s) unchecked)`);
    return out;
  }
  if (reads.length > MAX_SHOP_STRIPE_READS) {
    out.caps.push(`shops stripe check: ${reads.length} to compare, only ${MAX_SHOP_STRIPE_READS} checked`);
  }
  const batch = reads.slice(0, MAX_SHOP_STRIPE_READS);
  const started = Date.now();
  for (let i = 0; i < batch.length; i += SHOP_READ_CONCURRENCY) {
    if (Date.now() - started > SHOP_STRIPE_BUDGET_MS) {
      out.caps.push(`shops stripe check stopped at its ${SHOP_STRIPE_BUDGET_MS / 1000}s budget: ${i} of ${batch.length} checked`);
      break;
    }
    await Promise.all(batch.slice(i, i + SHOP_READ_CONCURRENCY).map((r) => r.run()));
  }
  if (failures.length) {
    out.notes.push(`shops stripe check incomplete: ${failures.length} read(s) failed (${failures.slice(0, 3).join(" | ")})`);
  }
  return out;
}
