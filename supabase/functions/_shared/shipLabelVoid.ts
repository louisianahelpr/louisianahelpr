/**
 * Shipping S6, part 1: a label void BEFORE pickup, and its refund after (docs/specs/shipping-draft.md 5.3; Q2259).
 * A bought label that will never be used (today: the card hold lapsed after the label was bought, so the order cannot
 * be charged) is voided so its postage goes back to the EasyPost balance; a void is only possible before the carrier
 * has the parcel (no acceptance scan). EasyPost answers a void (POST /v2/shipments/:id/refund) with refund_status
 * "submitted", and later "refunded" or "rejected" (docs.easypost.com/docs/shipments, read 2026-11-01); the money returns
 * to the balance 15+ days later (a float, not a loss; spec 5.3).
 * Two steps, never another order:
 *   1. requestShipVoid: compare-and-set bought -> void_requested, only while no acceptance scan exists (the database
 *      write itself carries the same before-pickup filter, so a scan that lands first wins and nothing is voided);
 *   2. runShipVoid, over 'void_requested' rows: read the shipment back FIRST; a void EasyPost already answered is
 *      recorded, never asked again; a shipment never asked (a crash between 1 and the POST) is asked once now;
 *      'submitted' waits for the next run; 'rejected' is recorded and pages ops (spent postage: the seller-debt rule
 *      of 5.3 books it in S6 part 2). A network or provider error is kept on the row and retried next run.
 *   3. (B134) once a void is settled (voided or void_rejected) the order is closed by declutter_ship_hold_released
 *      (20261102030530): an order whose hold is gone closes at no charge, items back on sale, both sides told; an order
 *      whose money was taken answers 'not_held' and is left alone. Any other answer or a failure pages ops.
 * CHANGED (OWN-10 live, 2026-12-11): a label is voided in its own label_mode (test or live), with that mode's key.
 * The ports are injected so vitest drives every branch (src/test/shipLabelVoid.test.ts); shipLabelRun.ts wires
 * EasyPost and the service-role database.
 */
import { labelStateAfterVoid } from "./easypostLabels.ts";
import { caughtMessage } from "./caughtMessage.ts";

export type VoidableShipment = {
  id: string;
  declutter_order_id: string;
  label_mode: "test" | "live";
  provider_shipment_id: string;
  tracking_status: string | null;
  accepted_at: string | null;
  /** When the label row was made (bought). Ages a waiting void; missing = treated as old (the slow cadence). */
  created_at?: string | null;
};

/*
 * OWN-10 live (2026-12-11, money review note): a LIVE void can sit 'submitted' at EasyPost for two weeks or more
 * (USPS refunds settle late). A waiting void was left due, so every run read it again (every 30 min), and ten waiting
 * rows filled the void pass's limit(10) for good: a newer void was never asked. A wait now moves the row's
 * next_attempt_at forward: every 30 minutes while the label is under a day old, then every 6 hours.
 */
export const VOID_WAIT_FRESH_MS = 30 * 60_000;
export const VOID_WAIT_OLD_MS = 6 * 60 * 60_000;
export const VOID_WAIT_SLOW_AFTER_MS = 24 * 60 * 60_000;

/** When a waiting void is read again: 30 min for a label under a day old, else 6 h (also for an unknown age). */
export function nextVoidCheckAt(createdAt: string | null | undefined, nowMs: number): string {
  const made = createdAt ? Date.parse(createdAt) : NaN;
  const young = Number.isFinite(made) && nowMs - made < VOID_WAIT_SLOW_AFTER_MS;
  return new Date(nowMs + (young ? VOID_WAIT_FRESH_MS : VOID_WAIT_OLD_MS)).toISOString();
}

type Answer = { ok: boolean; status: number; body: unknown };

export interface VoidPorts {
  /** GET /v2/shipments/:id */
  getShipment(mode: "test" | "live", shipmentId: string): Promise<Answer>;
  /** POST /v2/shipments/:id/refund */
  refundShipment(mode: "test" | "live", shipmentId: string): Promise<Answer>;
  /** void_requested -> voided | void_rejected (compare-and-set on void_requested). */
  recordVoid(id: string, state: "voided" | "void_rejected"): Promise<void>;
  /** Keeps the provider's error on the row (never the buyer's address); the row stays void_requested. */
  recordVoidError(id: string, error: string): Promise<void>;
  /** The void is still 'submitted': the row stays void_requested and is next read at nextAttemptAt (nextVoidCheckAt). */
  recordVoidWait(id: string, nextAttemptAt: string): Promise<void>;
  page(title: string, message: string, fields: Record<string, string>): Promise<void>;
  /**
   * B134: declutter_ship_hold_released (20261102030530) once the void is settled: an order whose hold is gone closes
   * at no charge (items back on sale, both sides told). It answers 'closed' / 'already', or 'not_held' for an order
   * whose money was taken (never closed this way); anything else is paged.
   */
  closeOrder(orderId: string): Promise<string>;
}

/** The answers of closeOrder that need nobody. */
const CLOSE_FINE = new Set(["closed", "already", "not_held"]);

/** The carrier has not taken the parcel: no acceptance scan and no tracking past pre-transit. */
export function beforePickup(s: Pick<VoidableShipment, "tracking_status" | "accepted_at">): boolean {
  return s.accepted_at === null && (s.tracking_status === null || s.tracking_status === "pre_transit");
}

export type RequestVoidOutcome = "void_requested" | "void_too_late" | "skipped_unknown_mode" | "skipped";

/** Step 1. markVoidRequested is the database compare-and-set (bought + before pickup -> void_requested). */
export async function requestShipVoid(
  s: VoidableShipment,
  p: { markVoidRequested(id: string): Promise<boolean>; page: VoidPorts["page"] },
): Promise<RequestVoidOutcome> {
  if (s.label_mode !== "test" && s.label_mode !== "live") return "skipped_unknown_mode";
  if (!beforePickup(s)) {
    await p.page("Shipped order: label already with the carrier, cannot be voided",
      "A label that should be voided already has a carrier scan. It is spent postage (seller debt, Shipping S6 part 2).",
      { Order: s.declutter_order_id, Shipment: s.provider_shipment_id });
    return "void_too_late";
  }
  return (await p.markVoidRequested(s.id)) ? "void_requested" : "skipped";
}

export type VoidOutcome = "voided" | "void_rejected" | "void_wait" | "void_retry" | "skipped_unknown_mode";

/** Step 2, one 'void_requested' row. */
export async function runShipVoid(s: VoidableShipment, p: VoidPorts, nowMs: number = Date.now()): Promise<VoidOutcome> {
  if (s.label_mode !== "test" && s.label_mode !== "live") return "skipped_unknown_mode";
  const expect = { shipmentId: s.provider_shipment_id, mode: s.label_mode };
  // B134: the void is settled (the row has left void_requested, so this pass never sees it again): close the order now.
  // A close that fails or answers something unexpected is paged, never thrown (it would not be retried).
  const close = async () => {
    let answer: string;
    try {
      answer = await p.closeOrder(s.declutter_order_id);
    } catch (e) {
      // Not silent: the error becomes this void's answer, which the caller records and pages on.
      answer = `error: ${caughtMessage(e)}`.slice(0, 200);
    }
    if (!CLOSE_FINE.has(answer)) {
      await p.page("Shipped order: label voided but the order did not close",
        `The label was voided but closing the order answered "${answer}". Close the order by hand.`,
        { Order: s.declutter_order_id, Shipment: s.provider_shipment_id });
    }
  };
  const settle = async (state: ReturnType<typeof labelStateAfterVoid>): Promise<VoidOutcome | null> => {
    if (state === "voided") {
      await p.recordVoid(s.id, "voided");
      await close();
      return "voided";
    }
    if (state === "void_rejected") {
      await p.recordVoid(s.id, "void_rejected");
      await p.page("Shipping label void rejected",
        "EasyPost rejected the void of a label that was never used. The postage is spent (seller debt, Shipping S6 part 2).",
        { Order: s.declutter_order_id, Shipment: s.provider_shipment_id });
      await close();
      return "void_rejected";
    }
    if (state === "void_requested") {
      await p.recordVoidWait(s.id, nextVoidCheckAt(s.created_at, nowMs));
      return "void_wait";
    }
    return null;
  };

  // Read back first: a void already asked is never asked twice.
  const read = await p.getShipment(s.label_mode, s.provider_shipment_id);
  if (!read.ok) {
    await p.recordVoidError(s.id, `void read ${read.status}`);
    return "void_retry";
  }
  const already = await settle(labelStateAfterVoid(read.body, expect));
  if (already) return already;

  const asked = await p.refundShipment(s.label_mode, s.provider_shipment_id);
  if (!asked.ok) {
    await p.recordVoidError(s.id, `void ${asked.status}`);
    return "void_retry";
  }
  const answered = await settle(labelStateAfterVoid(asked.body, expect));
  if (answered) return answered;
  await p.recordVoidError(s.id, "void answer unreadable");
  return "void_retry";
}
