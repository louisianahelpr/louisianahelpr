/**
 * Shipping S3: the declutter-money step that runs the label worker (shipLabelWorker.ts) over the claimed shipments
 * that are due, with the real ports: EasyPost and Stripe in each row's own label_mode (OWN-10 live, 2026-12-11: test
 * rows on the test key and test Stripe, live rows on the live key and live Stripe) and the service-role database.
 * At most 10 a run; each row is one order's one label (idempotency key per order, money review fix 7).
 */
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { easypostKeyName } from "./easypostRates.ts";
import { nextAttemptDelayMs, reconcileShipCapture, runShipLabel, type ClaimedShipment, type LabelOutcome, type ReconcileOutcome, type ShipOrder } from "./shipLabelWorker.ts";
import { runShipVoid, type VoidableShipment, type VoidOutcome } from "./shipLabelVoid.ts";
import { runShipReturn, type ReturnOutcome, type ReturnRow } from "./shipReturnLabel.ts";
import { postSlackOpsAlert } from "./slack-alerts.ts";
import { caughtMessage } from "./caughtMessage.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
type Mode = "test" | "live";
/** The Stripe client for a mode (declutter-money: modes.clientFor). Made only when a row of that mode is due. */
export type StripeOf = (mode: Mode) => Stripe;
/** The EasyPost key for a mode, or null (EASYPOST_TEST_API_KEY / EASYPOST_API_KEY; never the other mode's key). */
function easypostKey(mode: Mode): string | null {
  return Deno.env.get(easypostKeyName(mode)) ?? null;
}
const isMode = (m: unknown): m is Mode => m === "test" || m === "live";
const EASYPOST = "https://api.easypost.com/v2/shipments";
const TIMEOUT_MS = 20_000;
/** A void that EasyPost has not settled (or did not answer) is asked again 30 min later. */
const VOID_RETRY_MS = 30 * 60_000;

/** The capture port, shared by the label worker and the crash reconcile (same amount, same per-order key). */
function captureWith(stripe: Stripe) {
  return async (pi: string, orderId: string, amountCents: number): Promise<"captured" | "hold_lost"> => {
    try {
      // amount_to_capture: a setup fee the account already paid elsewhere stays on the card (released with the
      // rest of the hold), never captured then refunded. The same amount on every retry (the RPC's answer is
      // stable), so the per-order idempotency key never sees different parameters.
      const r = await stripe.paymentIntents.capture(pi, { amount_to_capture: amountCents },
        { idempotencyKey: `declutter-ship-capture-${orderId}` });
      return r.status === "succeeded" ? "captured" : "hold_lost";
    } catch (e) {
      const code = (e as { code?: string }).code;
      // The hold is gone (expired or cancelled): nothing can be taken. Anything else is thrown and retried.
      if (code === "payment_intent_unexpected_state") return "hold_lost";
      throw e;
    }
  };
}

/** declutter_ship_setup_fee_at_capture: the cents to capture. */
function captureAmountWith(admin: Db) {
  return async (orderId: string): Promise<number> => {
    const { data, error: e } = await admin.rpc("declutter_ship_setup_fee_at_capture", { p_order_id: orderId });
    if (e) throw new Error(`capture amount failed: ${e.message}`);
    if (!Number.isInteger(data) || (data as number) <= 0) throw new Error(`capture amount unreadable: ${String(data)}`);
    return data as number;
  };
}

/** held -> captured | released, compare-and-set on 'held'. */
function setCaptureWith(admin: Db) {
  return async (orderId: string, st: "captured" | "released"): Promise<void> => {
    const { error: e } = await admin.from("declutter_orders").update({ ship_capture: st })
      .eq("id", orderId).eq("ship_capture", "held").select("id");
    if (e) throw new Error(`order capture state failed: ${e.message}`);
  };
}

/** Shipping S6: bought + no acceptance scan -> void_requested (compare-and-set; a scan that lands first wins). */
function requestVoidWith(admin: Db) {
  return async (shipmentId: string): Promise<boolean> => {
    const { data, error: e } = await admin.from("shipments")
      .update({ label_state: "void_requested", last_error: null, next_attempt_at: new Date().toISOString() })
      .eq("id", shipmentId).eq("label_state", "bought").is("accepted_at", null)
      .or("tracking_status.is.null,tracking_status.eq.pre_transit").select("id");
    if (e) throw new Error(`void request failed: ${e.message}`);
    return Array.isArray(data) && data.length === 1;
  };
}

/** One EasyPost caller per key: a timeout or network failure is an answer with ok false (the caller retries). */
function easypostCaller(key: string) {
  const auth = { Authorization: `Basic ${btoa(`${key}:`)}`, "Content-Type": "application/json" };
  return async (url: string, init: RequestInit) => {
    try {
      const res = await fetch(url, { ...init, headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) });
      return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
    } catch (e) {
      // Not silent: the network failure is the answer (ok false, status 0, its message), which the caller records.
      return { ok: false, status: 0, body: { error: caughtMessage(e).slice(0, 100) } };
    }
  };
}

function pageWith(shipmentId: string, labelMode: string) {
  return (title: string, message: string, fields: Record<string, string>) => postSlackOpsAlert({
    kind: "money_at_risk", severity: "warning", title, message, fields, oncePerDayKey: `ship-label-${shipmentId}-${title}`,
    // A test-mode label is test data: digest only, never a page. A live label pages (real postage, real money).
    seed: labelMode === "test",
  }).then(() => undefined);
}

type Counts = Partial<Record<LabelOutcome | ReconcileOutcome | VoidOutcome | ReturnOutcome, number>>;

export async function runShipLabels(admin: Db, stripeOf: StripeOf, record: (defect: string) => void): Promise<Counts> {
  const counts: Counts = {};
  await runClaimedLabels(admin, stripeOf, record, counts);
  await reconcileCaptures(admin, stripeOf, record, counts);
  await runVoids(admin, record, counts);
  await runReturns(admin, record, counts);
  return counts;
}

/**
 * Shipping S6 return labels (shipReturnLabel.ts runShipReturn; spec 5.3; 20261103212046): 'requested' rows an admin
 * asked for that are due, at most 5 a run, each on the key of its own label_mode (OWN-10 live).
 */
async function runReturns(admin: Db, record: (defect: string) => void, counts: Counts): Promise<void> {
  const { data: rows, error } = await admin.from("shipping_return_labels")
    .select("id, order_id, label_mode, provider_shipment_id, attempts, outbound:shipments!inner(provider_shipment_id, quoted_cents)")
    .eq("state", "requested").lte("next_attempt_at", new Date().toISOString()).order("next_attempt_at").limit(5);
  if (error) {
    // 42P01 / 42703: the return label migration is not on this database yet; nothing to do.
    if (error.code === "42P01" || error.code === "42703") return;
    record(`ship returns: read failed: ${error.message}`);
    return;
  }
  if (!rows || rows.length === 0) return;
  for (const raw of rows as (Omit<ReturnRow, "outbound_shipment_id" | "cap_cents"> & { outbound: { provider_shipment_id: string | null; quoted_cents: number } | null })[]) {
    const mode = raw.label_mode;
    const key = isMode(mode) ? easypostKey(mode) : null;
    if (isMode(mode) && !key) {
      record(`ship returns: the EasyPost ${mode} key is not set`);
      continue;
    }
    // An unknown mode reaches runShipReturn with no key, which fails the row before any call.
    const call = easypostCaller(key ?? "");
    const out = raw.outbound;
    if (!out?.provider_shipment_id) {
      record(`ship return ${raw.id}: its outbound shipment has no EasyPost id`);
      continue;
    }
    const r: ReturnRow = { ...raw, outbound_shipment_id: out.provider_shipment_id, cap_cents: out.quoted_cents };
    try {
      const outcome = await runShipReturn(r, {
        getShipment: (id) => call(`${EASYPOST}/${id}`, { method: "GET" }),
        createShipment: (body) => call(EASYPOST, { method: "POST", body: JSON.stringify(body) }),
        buyShipment: (id, body) => call(`${EASYPOST}/${id}/buy`, { method: "POST", body: JSON.stringify(body) }),
        saveReturnShipment: async (id, shp) => {
          const { data, error: e } = await admin.from("shipping_return_labels")
            .update({ provider_shipment_id: shp, updated_at: new Date().toISOString() })
            .eq("id", id).eq("state", "requested").is("provider_shipment_id", null).select("id");
          if (e) throw new Error(`return shipment save failed: ${e.message}`);
          return Array.isArray(data) && data.length === 1;
        },
        recordBought: async (id, l) => {
          const { data, error: e } = await admin.rpc("declutter_ship_return_label_bought", {
            p_return_id: id, p_provider_shipment_id: l.shipmentId, p_tracking_code: l.trackingCode, p_label_url: l.labelUrl,
            p_cost_cents: l.costCents,
          });
          if (e) throw new Error(`return label record failed: ${e.message}`);
          return String(data);
        },
        recordFailed: async (id, why) => {
          const { error: e } = await admin.rpc("declutter_ship_return_label_failed", { p_return_id: id, p_why: why.slice(0, 500) });
          if (e) throw new Error(`return failure record failed: ${e.message}`);
        },
        recordRetry: async (id, attempts, why) => {
          const { error: e } = await admin.from("shipping_return_labels").update({
            attempts: Math.min(attempts, 100), last_error: why.slice(0, 500),
            next_attempt_at: new Date(Date.now() + nextAttemptDelayMs(attempts)).toISOString(),
          }).eq("id", id).eq("state", "requested").select("id");
          if (e) throw new Error(`return retry record failed: ${e.message}`);
        },
      });
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    } catch (e) {
      // Not silent: record() puts it in the run's defect list, which pages ops; the next return still runs.
      record(`ship return ${raw.id}: ${caughtMessage(e)}`.slice(0, 200));
    }
  }
}

/**
 * Shipping S6 void pass (shipLabelVoid.ts runShipVoid): 'void_requested' labels that are due, at most 10 a run. Runs
 * last, so a void this run's worker or reconcile requested is asked of EasyPost in the same call.
 */
async function runVoids(admin: Db, record: (defect: string) => void, counts: Counts): Promise<void> {
  const { data: rows, error } = await admin.from("shipments")
    .select("id, declutter_order_id, label_mode, provider_shipment_id, tracking_status, accepted_at, created_at")
    .eq("label_state", "void_requested").not("declutter_order_id", "is", null).lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at").limit(10);
  if (error) {
    if (error.code === "42P01" || error.code === "42703") return;
    record(`ship voids: read failed: ${error.message}`);
    return;
  }
  if (!rows || rows.length === 0) return;
  for (const s of rows as VoidableShipment[]) {
    const key = isMode(s.label_mode) ? easypostKey(s.label_mode) : null;
    if (isMode(s.label_mode) && !key) {
      record(`ship voids: the EasyPost ${s.label_mode} key is not set`);
      continue;
    }
    // An unknown mode reaches runShipVoid with no key, which skips it before any call.
    const call = easypostCaller(key ?? "");
    try {
      const outcome = await runShipVoid(s, {
        getShipment: (_m, id) => call(`${EASYPOST}/${id}`, { method: "GET" }),
        refundShipment: (_m, id) => call(`${EASYPOST}/${id}/refund`, { method: "POST" }),
        recordVoid: async (id, state) => {
          const { error: e } = await admin.from("shipments").update({ label_state: state, last_error: null })
            .eq("id", id).eq("label_state", "void_requested").select("id");
          if (e) throw new Error(`void record failed: ${e.message}`);
        },
        recordVoidError: async (id, why) => {
          const { error: e } = await admin.from("shipments").update({
            last_error: why.slice(0, 500), next_attempt_at: new Date(Date.now() + VOID_RETRY_MS).toISOString(),
          }).eq("id", id).eq("label_state", "void_requested").select("id");
          if (e) throw new Error(`void error record failed: ${e.message}`);
        },
        recordVoidWait: async (id, nextAttemptAt) => {
          const { error: e } = await admin.from("shipments").update({ next_attempt_at: nextAttemptAt })
            .eq("id", id).eq("label_state", "void_requested").select("id");
          if (e) throw new Error(`void wait record failed: ${e.message}`);
        },
        page: pageWith(s.id, s.label_mode),
        closeOrder: async (orderId) => {
          const { data, error: e } = await admin.rpc("declutter_ship_hold_released", { p_order_id: orderId });
          if (e) throw new Error(`closing the voided order failed: ${e.message}`);
          return String(data);
        },
      });
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    } catch (e) {
      // Not silent: record() puts it in the run's defect list, which pages ops; the next shipment still runs.
      record(`ship void ${s.id}: ${caughtMessage(e)}`.slice(0, 200));
    }
  }
}

/**
 * The crash reconcile (reconcileShipCapture): paid ship orders still 'held' whose shipment is already 'bought'. At most
 * 10 a run. Runs after the label pass in the same declutter-money call, so a label this run bought and captured is
 * already 'captured' and is not read here.
 */
async function reconcileCaptures(admin: Db, stripeOf: StripeOf, record: (defect: string) => void,
  counts: Counts): Promise<void> {
  const { data: orders, error } = await admin.from("declutter_orders")
    .select("id, status, ship_capture, stripe_payment_intent_id")
    .eq("status", "paid").eq("handover", "ship").eq("ship_capture", "held").limit(50);
  if (error) {
    if (error.code === "42P01" || error.code === "42703") return;
    record(`ship capture reconcile: held orders read failed: ${error.message}`);
    return;
  }
  if (!orders || orders.length === 0) return;
  const byId = new Map((orders as (ShipOrder & { id: string })[]).map((o) => [o.id, o]));
  const { data: rows, error: sErr } = await admin.from("shipments")
    .select("id, declutter_order_id, label_mode, provider_shipment_id")
    .eq("label_state", "bought").in("declutter_order_id", [...byId.keys()]).limit(10);
  if (sErr) {
    record(`ship capture reconcile: bought read failed: ${sErr.message}`);
    return;
  }
  if (!rows || rows.length === 0) return;
  for (const s of rows as Pick<ClaimedShipment, "id" | "declutter_order_id" | "label_mode" | "provider_shipment_id">[]) {
    let stripe: Stripe | null = null;
    if (isMode(s.label_mode)) {
      try {
        stripe = stripeOf(s.label_mode);
      } catch (e) {
        // Not silent: record() puts it in the run's defect list, which pages ops; the next order still runs.
        record(`ship capture reconcile: no ${s.label_mode}-mode Stripe client: ${caughtMessage(e)}`);
        continue;
      }
    }
    try {
      // An unknown mode is answered 'skipped_unknown_mode' before any port runs.
      const outcome = await reconcileShipCapture(s, byId.get(s.declutter_order_id) ?? null, {
        intentStatus: async (pi) => (await stripe!.paymentIntents.retrieve(pi)).status,
        captureAmount: captureAmountWith(admin),
        capture: (pi, orderId, amount) => captureWith(stripe!)(pi, orderId, amount),
        setCapture: setCaptureWith(admin),
        page: pageWith(s.id, s.label_mode),
        requestVoid: requestVoidWith(admin),
      });
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    } catch (e) {
      // Not silent: record() puts it in the run's defect list, which pages ops; the next order still runs.
      record(`ship capture reconcile ${s.id}: ${caughtMessage(e)}`.slice(0, 200));
    }
  }
}

async function runClaimedLabels(admin: Db, stripeOf: StripeOf, record: (defect: string) => void,
  counts: Counts): Promise<void> {
  const { data: rows, error } = await admin.from("shipments")
    .select("id, declutter_order_id, label_mode, provider_shipment_id, provider_rate_id, quoted_cents, attempts")
    .eq("label_state", "claimed").not("declutter_order_id", "is", null).lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at").limit(10);
  if (error) {
    // 42P01 / 42703: the shipping migrations are not on this database yet; nothing to do.
    if (error.code === "42P01" || error.code === "42703") return;
    record(`ship labels: claimed read failed: ${error.message}`);
    return;
  }
  if (!rows || rows.length === 0) return;
  for (const s of (rows ?? []) as ClaimedShipment[]) {
    // OWN-10 live: each row on its own mode's key and Stripe client, made only when a row of that mode is due, so a
    // missing key or client for one mode never stops the other mode's rows or the rest of the money run.
    let stripe: Stripe | null = null;
    let key: string | null = null;
    if (isMode(s.label_mode)) {
      key = easypostKey(s.label_mode);
      if (!key) {
        record(`ship labels: the EasyPost ${s.label_mode} key is not set`);
        continue;
      }
      try {
        stripe = stripeOf(s.label_mode);
      } catch (e) {
        // Not silent: record() puts it in the run's defect list, which pages ops; the next label still runs.
        record(`ship labels: no ${s.label_mode}-mode Stripe client: ${caughtMessage(e)}`);
        continue;
      }
    }
    // A timeout or network failure is a retry (an unanswered buy is read back first next time).
    // An unknown mode is answered 'skipped_unknown_mode' by runShipLabel before any port runs.
    const call = easypostCaller(key ?? "");
    const { data: order, error: orderErr } = await admin.from("declutter_orders")
      .select("status, ship_capture, stripe_payment_intent_id").eq("id", s.declutter_order_id).maybeSingle();
    if (orderErr) {
      record(`ship labels: order ${s.declutter_order_id} read failed: ${orderErr.message}`);
      continue;
    }
    try {
      const outcome = await runShipLabel(s, order as ShipOrder | null, {
        getShipment: (_m, id) => call(`${EASYPOST}/${id}`, { method: "GET" }),
        buyShipment: (_m, id, body) => call(`${EASYPOST}/${id}/buy`, { method: "POST", body: JSON.stringify(body) }),
        rateBuyable: async (id, cents) => {
          const { data, error: e } = await admin.rpc("shipping_rate_buyable", { p_shipment_id: id, p_rate_cents: cents });
          if (e) throw new Error(`shipping_rate_buyable failed: ${e.message}`);
          return data === true;
        },
        recordBought: async (id, l) => {
          const { data, error: e } = await admin.from("shipments").update({
            label_state: "bought", label_cost_cents: l.costCents, tracking_code: l.trackingCode, label_path: l.labelUrl,
            tracking_status: "pre_transit", last_error: null, updated_at: new Date().toISOString(),
          }).eq("id", id).eq("label_state", "claimed").select("id");
          if (e) throw new Error(`label record failed: ${e.message}`);
          return Array.isArray(data) && data.length === 1;
        },
        recordFailed: async (id, reason) => {
          const { error: e } = await admin.from("shipments").update({ label_state: "failed", last_error: reason.slice(0, 500) })
            .eq("id", id).eq("label_state", "claimed").select("id");
          if (e) throw new Error(`label failure record failed: ${e.message}`);
        },
        recordRetry: async (id, attempts, why) => {
          const { error: e } = await admin.from("shipments").update({
            attempts: Math.min(attempts, 100), last_error: why,
            next_attempt_at: new Date(Date.now() + nextAttemptDelayMs(attempts)).toISOString(),
          }).eq("id", id).eq("label_state", "claimed").select("id");
          if (e) throw new Error(`label retry record failed: ${e.message}`);
        },
        captureAmount: captureAmountWith(admin),
        capture: (pi, orderId, amount) => captureWith(stripe!)(pi, orderId, amount),
        release: async (pi) => {
          const cur = await stripe!.paymentIntents.retrieve(pi);
          if (cur.status === "requires_capture") await stripe!.paymentIntents.cancel(pi);
        },
        setCapture: setCaptureWith(admin),
        closeReleased: async (orderId) => {
          const { data, error: e } = await admin.rpc("declutter_ship_hold_released", { p_order_id: orderId });
          if (e) throw new Error(`closing the released order failed: ${e.message}`);
          return String(data);
        },
        page: pageWith(s.id, s.label_mode),
        requestVoid: requestVoidWith(admin),
      });
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    } catch (e) {
      // Not silent: record() puts it in the run's defect list, which pages ops; the next label still runs.
      record(`ship label ${s.id}: ${caughtMessage(e)}`.slice(0, 200));
    }
  }
}
