// Declutter money against Stripe (BDQ-07), called by money-reconciliation next to Shops (shopReconcile.ts).
//
// READ-ONLY, like its caller: `.select()` on the database; on Stripe only `retrieve`. It reports, it never repairs.
//
// The same four questions Jobs and Shops are asked, for the last DECLUTTER_LOOKBACK_DAYS:
//   1. Did everything recorded as paid really take the money? Orders (total, plus the one-time setup fee unless the
//      order says 'not_charged', less the gift card part), raised delivery pay, and Bumps.
//   2. Does every payout marked sent have Stripe transfers of the recorded amount? Sellers, managers' shares, and the
//      Helprs who deliver (a raised delivery is one transfer per raise, recorded on the raise).
//   3. Does every refund marked sent have a Stripe refund of the recorded amount that did not fail? Sales, deliveries,
//      raised pay, and a setup fee charged twice.
//   4. Does every sale handed over more than 48 hours ago have a payout row at all? ('nothing_due' is a row.)
//
// Each table is read by its own date, not through its order: a refund for a payment that found no order is money too.
// Test data never reaches the owner: is_seed rows are left out, and so is anything paid in Stripe TEST mode.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { scanAll, scanAllIn, scanDefect } from "./paginate.ts";
import { isTestObjectUnderLiveKey, logTestObjectUnderLiveKey } from "./stripeAccountUsable.ts";

const DECLUTTER_LOOKBACK_DAYS = 35;
const DECLUTTER_PAYOUT_GRACE_HOURS = 48;
/**
 * Stripe reads in one run. More than that, or a slow Stripe, and the next run carries on where this one stopped: the
 * place is in this run's own answer, which cron_run_log keeps, so nothing is written here. Refunds go first, with half
 * of each run kept for the rest, so neither can hold up the other. A round of the list that would take longer than
 * MAX_ROUND_DAYS says so: rows would leave the window unread.
 */
const MAX_DECLUTTER_STRIPE_READS = 200;
const DECLUTTER_STRIPE_BUDGET_MS = 8_000;
const DECLUTTER_READ_CONCURRENCY = 5;
const MAX_ROUND_DAYS = 28;

/** declutter_row_id marks the hit as ours, so its own is_seed decides who hears it (money-reconciliation isSeedHit). */
type DeclutterHit = { row_id: string; declutter_row_id: string; table: string; is_seed: boolean } & Record<string, unknown>;
export type DeclutterReconcileResult = {
  chargeMismatch: DeclutterHit[];
  payoutMismatch: DeclutterHit[];
  refundMismatch: DeclutterHit[];
  payoutMissing: DeclutterHit[];
  notes: string[];
  caps: string[];
  scanned: { orders: number; bumps: number; payouts: number; refunds: number; stripe_reads: number; to_compare?: number; resume?: Resume };
};
/** The last thing compared in each list, when the run did not reach its end. */
type Resume = { refunds?: string; rest?: string };
type Read = { key: string; run: () => Promise<void> };

/** `list` in one fixed order, starting right after `last`. New rows take their place in that order. */
function from(list: Read[], last: string | undefined): Read[] {
  const sorted = [...list].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const at = last ? sorted.findIndex((r) => r.key > last) : 0;
  return at <= 0 ? sorted : [...sorted.slice(at), ...sorted.slice(0, at)];
}

type Seeded = { id: string; is_seed: boolean | null };
type Order = Seeded & {
  status: string; handover: string; paid_with: string | null; ship_capture: string | null;
  stripe_payment_intent_id: string | null; stripe_checkout_session_id: string | null;
  total_cents: number; gift_cents: number | null; setup_fee_cents: number | null; setup_fee_state: string | null;
  setup_fee_refund_id: string | null; paid_at: string | null; handed_over_at: string | null;
};
type Payout = Seeded & { order_id: string | null; status: string; amount_cents: number; stripe_transfer_id: string | null };
type TaskPayout = Seeded & { task_id: string; status: string; amount_cents: number; stripe_transfer_id: string | null };
type Refund = Seeded & {
  order_id: string | null; status: string; refund_cents: number; gift_refund_cents: number | null;
  stripe_refund_ref: string | null; payment_livemode?: boolean | null; stripe_payment_intent_id?: string | null;
  settled_by_hand_ref?: string | null;
};
type Raise = Seeded & {
  order_id: string | null; task_id: string | null; status: string; livemode: boolean | null; paid_cents: number | null;
  stripe_payment_intent_id: string | null; payout_transfer_id: string | null; refund_cents: number | null; stripe_refund_ref: string | null;
};
type Bump = { id: string; seller_id: string | null; status: string; amount_cents: number; stripe_session_id: string | null };

const ORDER_COLS = "id, is_seed, status, handover, paid_with, ship_capture, stripe_payment_intent_id, stripe_checkout_session_id, total_cents, gift_cents, setup_fee_cents, setup_fee_state, setup_fee_refund_id, paid_at, handed_over_at";

/** What the card should have paid. More than one figure only where the row cannot say which. */
function expectedOnCard(o: Order): number[] {
  const sale = Number(o.total_cents) - Number(o.gift_cents ?? 0);
  const fee = o.setup_fee_state === "not_charged" ? 0 : Number(o.setup_fee_cents ?? 0);
  // A shipped order is a hold until the label is bought; a setup fee already paid elsewhere is then left uncaptured
  // (shipLabelRun.ts), and the row does not say that it was.
  return o.handover === "ship" && fee > 0 ? [sale + fee, sale] : [sale + fee];
}

export async function reconcileDeclutter(
  // deno-lint-ignore no-explicit-any
  admin: any,
  stripe: Stripe | null,
  opts: { includeSeed: boolean; nowMs: number },
): Promise<DeclutterReconcileResult> {
  const out: DeclutterReconcileResult = {
    chargeMismatch: [], payoutMismatch: [], refundMismatch: [], payoutMissing: [], notes: [], caps: [],
    scanned: { orders: 0, bumps: 0, payouts: 0, refunds: 0, stripe_reads: 0 },
  };
  const since = new Date(opts.nowMs - DECLUTTER_LOOKBACK_DAYS * 86_400_000).toISOString();
  const judged = (r: { is_seed: boolean | null }) => opts.includeSeed || r.is_seed !== true;

  /** Rows of one table stamped inside the window. The seed filter is asked of the database and checked again in code. */
  const recent = async <T extends Seeded>(table: string, cols: string, stamp: string): Promise<T[]> => {
    const scan = await scanAll<T>(table, (countOpt) => {
      const q = admin.from(table).select(cols, countOpt).gte(stamp, since).order("id", { ascending: true });
      return opts.includeSeed ? q : q.eq("is_seed", false);
    });
    const cap = scanDefect(table, scan);
    if (cap) out.caps.push(cap);
    return scan.rows.filter(judged);
  };
  const inTestMode = (sessionId: string | null | undefined) => !!sessionId && sessionId.startsWith("cs_test_");

  const orders = (await recent<Order>("declutter_orders", ORDER_COLS, "paid_at"))
    .filter((o) => o.paid_at != null && o.paid_with !== "free" && !inTestMode(o.stripe_checkout_session_id));
  const payoutCols = "id, is_seed, order_id, status, amount_cents, stripe_transfer_id";
  const sellerPayouts = await recent<Payout>("declutter_payouts", payoutCols, "executed_at");
  const managerPayouts = await recent<Payout>("declutter_manager_payouts", payoutCols, "executed_at");
  const helprPayouts = await recent<TaskPayout>("helpr_task_payouts", "id, is_seed, task_id, status, amount_cents, stripe_transfer_id", "executed_at");
  const refundCols = "id, is_seed, order_id, status, refund_cents, gift_refund_cents, stripe_refund_ref";
  const refunds = await recent<Refund>("declutter_refunds", `${refundCols}, payment_livemode, stripe_payment_intent_id`, "executed_at");
  const deliveryRefunds = await recent<Refund>("declutter_delivery_refunds", `${refundCols}, settled_by_hand_ref, stripe_payment_intent_id`, "executed_at");
  const raises = (await recent<Raise>("declutter_delivery_raises",
    "id, is_seed, order_id, task_id, status, livemode, paid_cents, stripe_payment_intent_id, payout_transfer_id, refund_cents, stripe_refund_ref", "paid_at"))
    .filter((r) => r.livemode !== false);

  // A bump row has no is_seed of its own: its seller says whether it is test data.
  const bumpScan = await scanAll<Bump>("declutter_bumps", (countOpt) =>
    admin.from("declutter_bumps").select("id, seller_id, status, amount_cents, stripe_session_id", countOpt).gte("paid_at", since).order("id", { ascending: true }));
  const bumpCap = scanDefect("declutter_bumps", bumpScan);
  if (bumpCap) out.caps.push(bumpCap);
  const paidBumps = bumpScan.rows.filter((b) => b.status === "paid" && !inTestMode(b.stripe_session_id));
  const testSellers = new Set<string>();
  const bumpSellers = [...new Set(paidBumps.map((b) => b.seller_id).filter((x): x is string => !!x))];
  if (bumpSellers.length) {
    const people = await scanAllIn<{ user_id: string; is_seed: boolean | null }>("profiles (bump sellers)", bumpSellers, (chunk, countOpt) =>
      admin.from("profiles").select("user_id, is_seed", countOpt).order("user_id", { ascending: true }).in("user_id", chunk));
    const cap = scanDefect("profiles (bump sellers)", people);
    if (cap) out.caps.push(cap);
    for (const p of people.rows) if (p.is_seed === true) testSellers.add(p.user_id);
  }
  const bumps = paidBumps.map((b) => ({ ...b, is_seed: !!b.seller_id && testSellers.has(b.seller_id) })).filter(judged);

  out.scanned.orders = orders.length;
  out.scanned.bumps = bumps.length;
  out.scanned.payouts = sellerPayouts.length + managerPayouts.length + helprPayouts.length;
  out.scanned.refunds = refunds.length + deliveryRefunds.length + raises.filter((r) => r.status === "refunded").length;

  const hit = (table: string, row: { id: string; is_seed: boolean | null }, extra: Record<string, unknown>): DeclutterHit =>
    ({ row_id: row.id, declutter_row_id: row.id, table, is_seed: row.is_seed === true, ...extra });

  // 4. Needs no Stripe. The payout row has no date while it waits, so it is asked for by order.
  const due = opts.nowMs - DECLUTTER_PAYOUT_GRACE_HOURS * 3_600_000;
  const handedOver = orders.filter((o) => o.status === "handed_over" && o.handed_over_at != null && new Date(o.handed_over_at).getTime() < due);
  if (handedOver.length) {
    const rows = await scanAllIn<{ id: string; order_id: string }>("declutter_payouts (handed over)", handedOver.map((o) => o.id), (chunk, countOpt) =>
      admin.from("declutter_payouts").select("id, order_id", countOpt).order("id", { ascending: true }).in("order_id", chunk));
    const cap = scanDefect("declutter_payouts (handed over)", rows);
    // Only when every row was read: a row we did not read is not a row that is missing.
    if (cap) out.caps.push(cap);
    else {
      const paidOut = new Set(rows.rows.map((p) => p.order_id));
      for (const o of handedOver) {
        if (!paidOut.has(o.id)) out.payoutMissing.push(hit("declutter_orders", o, { handed_over_at: o.handed_over_at }));
      }
    }
  }

  const refundReads: Read[] = [];
  const restReads: Read[] = [];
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
        logTestObjectUnderLiveKey("money-reconciliation", { object, id, phase: "declutter" });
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

  // 1. Charges.
  const checkCharge = (table: string, row: Seeded, piId: string | null, expected: number[]) => {
    if (expected.every((c) => c === 0)) return;
    if (!piId) {
      out.chargeMismatch.push(hit(table, row, { expected_cents: expected, problem: "no payment recorded" }));
      return;
    }
    restReads.push({ key: `${table}:${row.id}`, run: async () => {
      const pi = await retrieve("payment_intent", piId, () => stripe!.paymentIntents.retrieve(piId));
      if (pi === undefined) return;
      if (pi?.status === "succeeded" && expected.includes(Number(pi.amount_received))) return;
      out.chargeMismatch.push(hit(table, row, {
        payment_intent: piId, expected_cents: expected,
        stripe_status: pi?.status ?? "missing", stripe_received_cents: pi?.amount_received ?? null,
      }));
    } });
  };
  for (const o of orders) {
    // A shipped order's money is only held until its label is bought, and a released hold took nothing.
    if (o.ship_capture === "held" || o.ship_capture === "released") continue;
    checkCharge("declutter_orders", o, o.stripe_payment_intent_id, expectedOnCard(o));
  }
  for (const r of raises) checkCharge("declutter_delivery_raises", r, r.stripe_payment_intent_id, [Number(r.paid_cents ?? 0)]);
  for (const b of bumps) {
    const id = b.stripe_session_id;
    if (!id) {
      out.chargeMismatch.push(hit("declutter_bumps", b, { expected_cents: [b.amount_cents], problem: "no payment recorded" }));
      continue;
    }
    restReads.push({ key: `declutter_bumps:${b.id}`, run: async () => {
      const s = await retrieve("checkout_session", id, () => stripe!.checkout.sessions.retrieve(id));
      if (s === undefined) return;
      if (s?.payment_status === "paid" && Number(s.amount_total) === Number(b.amount_cents)) return;
      out.chargeMismatch.push(hit("declutter_bumps", b, {
        checkout_session: id, expected_cents: [b.amount_cents],
        stripe_status: s?.payment_status ?? "missing", stripe_received_cents: s?.amount_total ?? null,
      }));
    } });
  }

  // 2. Payouts.
  const checkPayout = (table: string, p: Seeded & { amount_cents: number }, ids: Array<string | null>) => {
    const legs = [...new Set(ids.filter((x): x is string => !!x))];
    restReads.push({ key: `${table}:${p.id}`, run: async () => {
      let sent = 0;
      const missing: string[] = [];
      for (const id of legs) {
        const t = await retrieve("transfer", id, () => stripe!.transfers.retrieve(id));
        if (t === undefined) return;
        if (t === null) missing.push(id);
        else sent += Number(t.amount ?? 0);
      }
      if (legs.length && !missing.length && sent === Number(p.amount_cents)) return;
      out.payoutMismatch.push(hit(table, p, {
        recorded_cents: p.amount_cents, stripe_sent_cents: sent, transfers: legs, missing_transfers: missing,
      }));
    } });
  };
  for (const p of sellerPayouts) if (p.status === "succeeded") checkPayout("declutter_payouts", p, [p.stripe_transfer_id]);
  for (const p of managerPayouts) if (p.status === "succeeded") checkPayout("declutter_manager_payouts", p, [p.stripe_transfer_id]);
  const sentToHelprs = helprPayouts.filter((p) => p.status === "succeeded");
  if (sentToHelprs.length) {
    // By task, whatever the raise's own date: a raise paid before the window can be part of a payout inside it.
    const parts = await scanAllIn<{ id: string; task_id: string; payout_transfer_id: string | null }>("declutter_delivery_raises (payout parts)",
      sentToHelprs.map((p) => p.task_id), (chunk, countOpt) =>
        admin.from("declutter_delivery_raises").select("id, task_id, payout_transfer_id", countOpt).eq("status", "applied").order("id", { ascending: true }).in("task_id", chunk));
    const cap = scanDefect("declutter_delivery_raises (payout parts)", parts);
    if (cap) out.caps.push(cap);
    else {
      for (const p of sentToHelprs) {
        checkPayout("helpr_task_payouts", p, [p.stripe_transfer_id, ...parts.rows.filter((r) => r.task_id === p.task_id).map((r) => r.payout_transfer_id)]);
      }
    }
  }

  // 3. Refunds. One made by hand in the Stripe Dashboard is for whatever amount the person typed, and two may cover one
  // row together: declutter_hand_refunds has them, by the payment they gave back.
  type Hand = { stripe_refund_id: string; stripe_payment_intent_id: string; amount_cents: number; failed_at: string | null };
  const handByPayment = new Map<string, Hand[]>();
  const refundPayments = [...new Set(refunds.filter((r) => r.status === "succeeded").map((r) => r.stripe_payment_intent_id).filter((x): x is string => !!x))];
  if (refundPayments.length) {
    const hands = await scanAllIn<Hand>("declutter_hand_refunds", refundPayments, (chunk, countOpt) =>
      admin.from("declutter_hand_refunds").select("stripe_refund_id, stripe_payment_intent_id, amount_cents, failed_at", countOpt)
        .order("stripe_refund_id", { ascending: true }).in("stripe_payment_intent_id", chunk));
    const cap = scanDefect("declutter_hand_refunds", hands);
    if (cap) out.caps.push(cap);
    // The delivery part and the sale are one payment, but not one debt: a refund that settled the delivery part (whenever
    // that was) gives the buyer nothing toward the sale. The setup fee's own refund is the same.
    const other = new Set<string>();
    if (hands.rows.length) {
      for (const [table, col] of [["declutter_delivery_refunds", "stripe_refund_ref"], ["declutter_orders", "setup_fee_refund_id"]] as const) {
        const taken = await scanAllIn<Record<string, string>>(`${table} (refunds by hand)`, hands.rows.map((h) => h.stripe_refund_id), (chunk, countOpt) =>
          admin.from(table).select(`id, ${col}`, countOpt).order("id", { ascending: true }).in(col, chunk));
        const takenCap = scanDefect(`${table} (refunds by hand)`, taken);
        if (takenCap) out.caps.push(takenCap);
        for (const t of taken.rows) other.add(t[col]);
      }
    }
    for (const h of hands.rows) if (!other.has(h.stripe_refund_id)) handByPayment.set(h.stripe_payment_intent_id, [...(handByPayment.get(h.stripe_payment_intent_id) ?? []), h]);
  }
  /** What the refunds made by hand really gave back, asked of Stripe one by one. undefined: Stripe did not say. */
  const givenByHand = async (hands: Hand[]): Promise<number | undefined> => {
    let sum = 0;
    for (const h of hands) {
      const re = await retrieve("refund", h.stripe_refund_id, () => stripe!.refunds.retrieve(h.stripe_refund_id));
      if (re === undefined) return undefined;
      if (re?.status === "succeeded" || re?.status === "pending") sum += Number(re.amount);
    }
    return sum;
  };
  const checkRefund = (table: string, r: Seeded, onCard: number, id: string | null, byHand: { piId?: string | null; settledOnPayment?: string | null } = {}) => {
    // An all-gift refund went back to the gift balance; Stripe was never asked.
    if (onCard === 0) return;
    if (!id) {
      out.refundMismatch.push(hit(table, r, { recorded_cents: onCard, problem: "no Stripe refund recorded" }));
      return;
    }
    const hands = (byHand.piId ? handByPayment.get(byHand.piId) ?? [] : []).filter((h) => h.failed_at === null);
    if (hands.some((h) => h.stripe_refund_id === id)) {
      refundReads.push({ key: `${table}:${r.id}`, run: async () => {
        const given = await givenByHand(hands);
        if (given === undefined || given >= onCard) return;
        out.refundMismatch.push(hit(table, r, {
          refund: id, recorded_cents: onCard, stripe_refund_cents: given, refunds_by_hand: hands.map((h) => h.stripe_refund_id),
        }));
      } });
      return;
    }
    refundReads.push({ key: `${table}:${r.id}`, run: async () => {
      const re = await retrieve("refund", id, () => stripe!.refunds.retrieve(id));
      if (re === undefined) return;
      // 'pending' is a refund on its way (bank payments take days); failed and canceled never arrive.
      const moving = re?.status === "succeeded" || re?.status === "pending";
      // One a person made and recorded for this row may be for more than it owes, never for less, and only on this row's own
      // payment: the id of another buyer's bigger refund, typed in by mistake, gave this buyer nothing.
      const refunded = typeof re?.payment_intent === "string" ? re.payment_intent : re?.payment_intent?.id;
      const onItsPayment = !!byHand.settledOnPayment && refunded === byHand.settledOnPayment;
      if (moving && (Number(re?.amount) === onCard || (onItsPayment && Number(re?.amount) > onCard))) return;
      out.refundMismatch.push(hit(table, r, {
        refund: id, recorded_cents: onCard, stripe_status: re?.status ?? "missing", stripe_refund_cents: re?.amount ?? null,
      }));
    } });
  };
  for (const [table, list] of [["declutter_refunds", refunds], ["declutter_delivery_refunds", deliveryRefunds]] as const) {
    for (const r of list) {
      if (r.status !== "succeeded" || r.payment_livemode === false) continue;
      checkRefund(table, r, Number(r.refund_cents) - Number(r.gift_refund_cents ?? 0), r.stripe_refund_ref,
        table === "declutter_refunds" ? { piId: r.stripe_payment_intent_id } : { settledOnPayment: r.settled_by_hand_ref && r.settled_by_hand_ref === r.stripe_refund_ref ? r.stripe_payment_intent_id : null });
    }
  }
  // A raise an admin settled by hand has no mark on its own row (admin_payout_settle_by_hand); the settle ledger has it.
  const raisesBack = raises.filter((r) => r.status === "refunded");
  const raisesByHand = new Set<string>();
  if (raisesBack.length) {
    const settled = await scanAllIn<{ row_id: string; stripe_ref: string | null }>("payout_settlements (raises)", raisesBack.map((r) => r.id), (chunk, countOpt) =>
      admin.from("payout_settlements").select("id, row_id, stripe_ref", countOpt).eq("row_kind", "raise_refund").order("id", { ascending: true }).in("row_id", chunk));
    const cap = scanDefect("payout_settlements (raises)", settled);
    if (cap) out.caps.push(cap);
    for (const x of settled.rows) raisesByHand.add(`${x.row_id}:${x.stripe_ref}`);
  }
  for (const r of raisesBack) {
    checkRefund("declutter_delivery_raises", r, Number(r.refund_cents ?? 0), r.stripe_refund_ref, {
      settledOnPayment: raisesByHand.has(`${r.id}:${r.stripe_refund_ref}`) ? r.stripe_payment_intent_id : null,
    });
  }
  for (const o of orders) if (o.setup_fee_state === "refunded") checkRefund("declutter_orders", o, Number(o.setup_fee_cents ?? 0), o.setup_fee_refund_id);

  const all = refundReads.length + restReads.length;
  if (!all) return out;
  // The newest run that got as far as this list: one that crashed or answered nothing must not send it back to the top.
  let last: Resume = {};
  const { data: before, error: beforeError } = await admin.from("cron_run_log").select("body")
    .eq("jobname", "money-reconciliation").not("body->scanned->declutter", "is", null)
    .order("occurred_at", { ascending: false }).limit(1).maybeSingle();
  if (beforeError) out.notes.push(`declutter stripe check began at the top: the last run could not be read (${beforeError.message})`);
  else last = (before?.body?.scanned?.declutter?.resume as Resume | undefined) ?? {};
  if (!stripe) {
    out.notes.push(`declutter stripe check skipped: STRIPE_SECRET_KEY not set (${all} charge(s), payout(s) and refund(s) unchecked)`);
    if (last.refunds || last.rest) out.scanned.resume = last;
    return out;
  }
  // Refunds may use what the rest leaves of a run, and the other way round.
  const half = Math.floor(MAX_DECLUTTER_STRIPE_READS / 2);
  const refundBatch = from(refundReads, last.refunds).slice(0, Math.max(half, MAX_DECLUTTER_STRIPE_READS - restReads.length));
  const batch = [...refundBatch, ...from(restReads, last.rest)].slice(0, MAX_DECLUTTER_STRIPE_READS);
  const started = Date.now();
  let done = 0;
  while (done < batch.length && Date.now() - started <= DECLUTTER_STRIPE_BUDGET_MS) {
    await Promise.all(batch.slice(done, done + DECLUTTER_READ_CONCURRENCY).map((read) => read.run()));
    done = Math.min(done + DECLUTTER_READ_CONCURRENCY, batch.length);
  }
  if (done < all) {
    const doneRefunds = Math.min(done, refundBatch.length), doneRest = done - doneRefunds;
    out.scanned.to_compare = all;
    out.scanned.resume = {
      ...(doneRefunds < refundReads.length ? { refunds: doneRefunds ? refundBatch[doneRefunds - 1].key : last.refunds } : {}),
      ...(doneRest < restReads.length ? { rest: doneRest ? batch[done - 1].key : last.rest } : {}),
    };
    const days = Math.max(refundReads.length / Math.max(doneRefunds, 0.001), restReads.length / Math.max(doneRest, 0.001));
    if (days > MAX_ROUND_DAYS) {
      out.caps.push(`declutter stripe check: ${done} of ${all} compared in one run, too slow to reach every row within ${MAX_ROUND_DAYS} days`);
    }
  }
  if (failures.length) {
    out.notes.push(`declutter stripe check incomplete: ${failures.length} read(s) failed (${failures.slice(0, 3).join(" | ")})`);
  }
  return out;
}
