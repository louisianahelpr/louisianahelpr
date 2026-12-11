/**
 * Shipping S6 part 1 (supabase/functions/_shared/shipLabelVoid.ts; docs/specs/shipping-draft.md 5.3; Q2259): a label
 * that will never be used is voided BEFORE pickup, and its refund is followed after. Read back first (a void already
 * asked is never asked twice); 'submitted' waits; 'refunded' -> voided; 'rejected' -> void_rejected + ops page; a
 * provider error is kept and retried; a live label is voided on the live key (OWN-10 live, 2026-12-11; it was never
 * touched) and an answer in the other mode is never trusted; a scanned label is never voided. The worker and the
 * crash reconcile request the void when the hold is lost after the label was bought, and the run asks EasyPost.
 *
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |   const already = await settle(labelStateAfterVoid(read.body, expect));\n  if (already) return already; |   const already = null;
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |   if (s.label_mode !== "test" && s.label_mode !== "live") return "skipped_unknown_mode";\n  const expect | const expect
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |   const read = await p.getShipment(s.label_mode, s.provider_shipment_id); |   const read = await p.getShipment("test", s.provider_shipment_id);
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |   const expect = { shipmentId: s.provider_shipment_id, mode: s.label_mode }; |   const expect = { shipmentId: s.provider_shipment_id, mode: "test" as const };
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |   return s.accepted_at === null && (s.tracking_status === null \|\| s.tracking_status === "pre_transit"); |   return true;
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |       await p.recordVoid(s.id, "void_rejected");\n      await p.page( |       await p.recordVoid(s.id, "void_rejected");\n      void (
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |     await p.recordVoidError(s.id, `void ${asked.status}`);\n    return "void_retry"; |     await p.recordVoid(s.id, "void_rejected");\n    return "void_rejected";
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |     if (state === "voided") { |     if (state === "void_requested") {
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |       `The card hold lapsed or was cancelled after the label was bought. ${voidLine(await p.requestVoid(s.id))}`,\n        { Order: s.declutter_order_id, Shipment: s.provider_shipment_id, PaymentIntent: pi });\n      return "capture_lost"; |       "The card hold lapsed.",\n        { Order: s.declutter_order_id, Shipment: s.provider_shipment_id, PaymentIntent: pi });\n      return "capture_lost";
 * @mutate supabase/functions/_shared/shipLabelRun.ts |   await runVoids(admin, record, counts); |
 * @mutate supabase/functions/_shared/shipLabelRun.ts |       .eq("id", shipmentId).eq("label_state", "bought").is("accepted_at", null) |       .eq("id", shipmentId).eq("label_state", "bought")
 * @mutate supabase/functions/_shared/shipLabelRun.ts |       .or("tracking_status.is.null,tracking_status.eq.pre_transit").select("id"); |       .select("id");
 * @mutate supabase/functions/_shared/shipLabelRun.ts |         refundShipment: (_m, id) => call(`${EASYPOST}/${id}/refund`, { method: "POST" }), |         refundShipment: (_m, id) => call(`${EASYPOST}/${id}/buy`, { method: "POST" }),
 * B134: a settled void closes the order (declutter_ship_hold_released, 20261102030530; PGlite shippingVoidedOrderCloses).
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |       await p.recordVoid(s.id, "voided");\n      await close(); |       await p.recordVoid(s.id, "voided");
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |         { Order: s.declutter_order_id, Shipment: s.provider_shipment_id });\n      await close();\n      return "void_rejected"; |         { Order: s.declutter_order_id, Shipment: s.provider_shipment_id });\n      return "void_rejected";
 * @mutate supabase/functions/_shared/shipLabelVoid.ts | const CLOSE_FINE = new Set(["closed", "already", "not_held"]); | const CLOSE_FINE = new Set(["closed", "already", "not_held", "label_bought"]);
 * @mutate supabase/functions/_shared/shipLabelVoid.ts |       answer = `error: ${caughtMessage(e)}`.slice(0, 200); |       throw e;
 * @mutate supabase/functions/_shared/shipLabelRun.ts |           const { data, error: e } = await admin.rpc("declutter_ship_hold_released", { p_order_id: orderId });\n          if (e) throw new Error(`closing the voided order failed | const { data, error: e } = await admin.rpc("declutter_ship_hold_refund_released", { p_order_id: orderId });\n          if (e) throw new Error(`closing the voided order failed
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  beforePickup, nextVoidCheckAt, requestShipVoid, runShipVoid, VOID_WAIT_FRESH_MS, VOID_WAIT_OLD_MS, type VoidableShipment,
  type VoidPorts,
} from "../../supabase/functions/_shared/shipLabelVoid";
import { runShipLabel, type ShipLabelPorts } from "../../supabase/functions/_shared/shipLabelWorker";
import { blankComments } from "./helpers/blankNonCode";

const SHP = "shp_void";
const row = (over: Partial<VoidableShipment> = {}): VoidableShipment => ({
  id: "s1", declutter_order_id: "o1", label_mode: "test", provider_shipment_id: SHP, tracking_status: "pre_transit",
  accepted_at: null, ...over,
});
const shipment = (refund_status: string | null, over: Record<string, unknown> = {}) => ({ id: SHP, mode: "test", refund_status, ...over });

function ports(readBody: unknown, refundBody: unknown, over: Partial<VoidPorts> = {}) {
  const calls: string[] = [];
  const p: VoidPorts = {
    getShipment: async () => { calls.push("get"); return { ok: true, status: 200, body: readBody }; },
    refundShipment: async () => { calls.push("refund"); return { ok: true, status: 200, body: refundBody }; },
    recordVoid: async (_id, st) => { calls.push(`record:${st}`); },
    recordVoidError: async (_id, why) => { calls.push(`error:${why}`); },
    recordVoidWait: async () => { calls.push("wait"); },
    page: async () => { calls.push("page"); },
    closeOrder: async (id) => { calls.push(`close:${id}`); return "closed"; },
    ...over,
  };
  return { p, calls };
}

describe("runShipVoid: a 'void_requested' label", () => {
  it("never asked: asks EasyPost once; 'submitted' waits for the next run", async () => {
    const { p, calls } = ports(shipment(null), shipment("submitted"));
    expect(await runShipVoid(row(), p)).toBe("void_wait");
    expect(calls).toEqual(["get", "refund", "wait"]);
  });
  it("a void already submitted is read back and never asked again", async () => {
    const { p, calls } = ports(shipment("submitted"), shipment("submitted"));
    expect(await runShipVoid(row(), p)).toBe("void_wait");
    expect(calls).toEqual(["get", "wait"]);
  });
  it("refunded (now or on read-back): recorded voided, the order closed (B134), no page", async () => {
    for (const [read, ask, want] of [
      [shipment(null), shipment("refunded"), ["get", "refund", "record:voided", "close:o1"]],
      [shipment("refunded"), null, ["get", "record:voided", "close:o1"]],
    ] as const) {
      const { p, calls } = ports(read, ask);
      expect(await runShipVoid(row(), p)).toBe("voided");
      expect(calls).toEqual(want);
    }
  });
  it("rejected: recorded void_rejected and ops is paged (spent postage)", async () => {
    const { p, calls } = ports(shipment(null), shipment("rejected"));
    expect(await runShipVoid(row(), p)).toBe("void_rejected");
    expect(calls).toEqual(["get", "refund", "record:void_rejected", "page", "close:o1"]);
  });
  it("B134: the close answers already / not_held (money taken: never closed this way): nobody is paged", async () => {
    for (const answer of ["already", "not_held"]) {
      const { p, calls } = ports(shipment("refunded"), null, { closeOrder: async () => answer });
      expect(await runShipVoid(row(), p)).toBe("voided");
      expect(calls).toEqual(["get", "record:voided"]);
    }
  });
  it("B134: a close that answers something else, or fails, pages ops to close it by hand and is never thrown", async () => {
    const pages: string[] = [];
    for (const over of [{ closeOrder: async () => "label_bought" }, { closeOrder: async () => { throw new Error("db down"); } }]) {
      const { p, calls } = ports(shipment("refunded"), null, { ...over, page: async (_t, m) => { calls.push("page"); pages.push(m); } });
      expect(await runShipVoid(row(), p)).toBe("voided");
      expect(calls).toEqual(["get", "record:voided", "page"]);
    }
    expect(pages[0]).toContain('"label_bought"');
    expect(pages[1]).toContain("db down");
    expect(pages.every((m) => m.includes("Close the order by hand."))).toBe(true);
  });
  it("a provider error or an unreadable answer is kept on the row and retried, never recorded as settled", async () => {
    for (const [over, want] of [
      [{ getShipment: async () => ({ ok: false, status: 503, body: null }) }, ["error:void read 503"]],
      [{ refundShipment: async () => ({ ok: false, status: 0, body: null }) }, ["get", "error:void 0"]],
    ] as const) {
      const { p, calls } = ports(shipment(null), null, over as Partial<VoidPorts>);
      expect(await runShipVoid(row(), p)).toBe("void_retry");
      expect(calls).toEqual(want);
    }
    const odd = ports(shipment(null), shipment("refunded", { mode: "live" }));
    expect(await runShipVoid(row(), odd.p)).toBe("void_retry");
    expect(odd.calls).toEqual(["get", "refund", "error:void answer unreadable"]);
  });
  it("OWN-10 live: a live label is voided on the live key; a test-mode answer for it is never trusted", async () => {
    const modes: string[] = [];
    const live = (refund_status: string | null) => shipment(refund_status, { mode: "live" });
    const { p, calls } = ports(live(null), live("refunded"), {
      getShipment: async (m) => { modes.push(`get:${m}`); calls.push("get"); return { ok: true, status: 200, body: live(null) }; },
      refundShipment: async (m) => { modes.push(`refund:${m}`); calls.push("refund"); return { ok: true, status: 200, body: live("refunded") }; },
    });
    expect(await runShipVoid(row({ label_mode: "live" }), p)).toBe("voided");
    expect(modes).toEqual(["get:live", "refund:live"]);
    expect(calls).toEqual(["get", "refund", "record:voided", "close:o1"]);
    // The same live row answered in TEST mode (a mis-pasted key): never recorded as voided.
    const wrong = ports(shipment(null), shipment("refunded"));
    expect(await runShipVoid(row({ label_mode: "live" }), wrong.p)).toBe("void_retry");
    expect(wrong.calls).toEqual(["get", "refund", "error:void answer unreadable"]);
  });
  it("a label in an unknown mode is never touched", async () => {
    const { p, calls } = ports(shipment(null), shipment("refunded"));
    expect(await runShipVoid(row({ label_mode: "other" as never }), p)).toBe("skipped_unknown_mode");
    expect(calls).toEqual([]);
  });
});

describe("requestShipVoid: only before pickup", () => {
  it("before pickup: compare-and-set to void_requested", async () => {
    const calls: string[] = [];
    const p = { markVoidRequested: async () => { calls.push("mark"); return true; }, page: async () => { calls.push("page"); } };
    expect(await requestShipVoid(row(), p)).toBe("void_requested");
    expect(await requestShipVoid(row({ tracking_status: null }), p)).toBe("void_requested");
    expect(calls).toEqual(["mark", "mark"]);
  });
  it("a scanned label is never voided (pages ops instead); a lost compare-and-set is skipped", async () => {
    expect(beforePickup({ tracking_status: "in_transit", accepted_at: null })).toBe(false);
    expect(beforePickup({ tracking_status: "pre_transit", accepted_at: "2026-11-01T10:00:00Z" })).toBe(false);
    const calls: string[] = [];
    const p = { markVoidRequested: async () => { calls.push("mark"); return false; }, page: async () => { calls.push("page"); } };
    expect(await requestShipVoid(row({ tracking_status: "in_transit" }), p)).toBe("void_too_late");
    expect(calls).toEqual(["page"]);
    expect(await requestShipVoid(row(), p)).toBe("skipped");
    expect(await requestShipVoid(row({ label_mode: "other" as never }), p)).toBe("skipped_unknown_mode");
  });
});

describe("the hold is lost after the label was bought: the void is requested", () => {
  it("the worker requests the void and says so in the ops page", async () => {
    const calls: string[] = [];
    const pages: string[] = [];
    const bought = { id: SHP, mode: "test", rates: [{ id: "r", rate: "7.33", currency: "USD" }],
      postage_label: { label_url: "https://x/l.pdf" }, tracking_code: "9400", selected_rate: { id: "r", rate: "7.33", currency: "USD" } };
    const p: ShipLabelPorts = {
      getShipment: async () => ({ ok: true, status: 200, body: bought }),
      buyShipment: async () => ({ ok: true, status: 200, body: bought }),
      rateBuyable: async () => true, recordBought: async () => true, recordFailed: async () => {}, recordRetry: async () => {},
      captureAmount: async () => 2485, capture: async () => "hold_lost", release: async () => {},
      setCapture: async (_o, st) => { calls.push(`set:${st}`); }, closeReleased: async () => "closed",
      page: async (_t, m) => { pages.push(m); },
      requestVoid: async (id) => { calls.push(`void:${id}`); return true; },
    };
    const claim = { id: "s1", declutter_order_id: "o1", label_mode: "test" as const, provider_shipment_id: SHP,
      provider_rate_id: "r", quoted_cents: 733, attempts: 0 };
    expect(await runShipLabel(claim, { status: "paid", ship_capture: "held", stripe_payment_intent_id: "pi" }, p)).toBe("capture_lost");
    expect(calls).toEqual(["void:s1"]);
    expect(pages.join(" ")).toContain("The label void was requested");
  });
  it("the run: worker and reconcile get the void port, the void pass runs last and asks /refund", () => {
    const run = blankComments(readFileSync("supabase/functions/_shared/shipLabelRun.ts", "utf8"));
    expect((run.match(/requestVoid: requestVoidWith\(admin\)/g) ?? []).length).toBe(2);
    expect(run.indexOf("await reconcileCaptures(")).toBeLessThan(run.indexOf("await runVoids("));
    expect(run).toContain(`.eq("label_state", "void_requested")`);
    expect(run).toContain("/refund`, { method: \"POST\" }");
    expect(run).toContain(`.eq("id", shipmentId).eq("label_state", "bought").is("accepted_at", null)`);
    expect(run).toContain(`.or("tracking_status.is.null,tracking_status.eq.pre_transit")`);
    // B134: the label worker's released-hold close and the void pass's close both call the one SQL close.
    expect((run.match(/admin\.rpc\("declutter_ship_hold_released"/g) ?? []).length).toBe(2);
    const voids = run.slice(run.indexOf("async function runVoids("));
    expect(voids.slice(0, voids.indexOf("\n}\n"))).toContain("closeOrder: async (orderId) =>");
  });
});

// OWN-10 live (2026-12-11): a live void can sit 'submitted' for two weeks or more. A wait used to leave the row due, so
// every run read it again and ten waiting rows filled the pass's limit(10) for good (a newer void was never asked). A
// wait now moves next_attempt_at: 30 min while the label is under a day old, then every 6 hours.
// @mutate supabase/functions/_shared/shipLabelVoid.ts |       await p.recordVoidWait(s.id, nextVoidCheckAt(s.created_at, nowMs)); |
// @mutate supabase/functions/_shared/shipLabelVoid.ts |   const young = Number.isFinite(made) && nowMs - made < VOID_WAIT_SLOW_AFTER_MS; |   const young = true;
// @mutate supabase/functions/_shared/shipLabelRun.ts |           const { error: e } = await admin.from("shipments").update({ next_attempt_at: nextAttemptAt }) |           const { error: e } = await admin.from("shipments").update({})
describe("a waiting void is read less often as it ages", () => {
  const NOW = Date.parse("2026-12-11T12:00:00Z");
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const HOUR = 60 * 60_000;

  it("each wait moves the row to its next check: 30 min under a day old, 6 h after (live and test alike)", async () => {
    for (const [made, gap] of [[ago(2 * HOUR), VOID_WAIT_FRESH_MS], [ago(23 * HOUR), VOID_WAIT_FRESH_MS],
      [ago(25 * HOUR), VOID_WAIT_OLD_MS], [ago(14 * 24 * HOUR), VOID_WAIT_OLD_MS]] as const) {
      for (const mode of ["test", "live"] as const) {
        const waits: [string, string][] = [];
        const { p } = ports(shipment("submitted", { mode }), null, {
          recordVoidWait: async (id, at) => { waits.push([id, at]); },
        });
        expect(await runShipVoid(row({ label_mode: mode, created_at: made }), p, NOW)).toBe("void_wait");
        expect(waits).toEqual([["s1", new Date(NOW + gap).toISOString()]]);
      }
    }
  });

  it("an unknown or unreadable age is treated as old (6 h), never as due now", () => {
    expect(nextVoidCheckAt(null, NOW)).toBe(new Date(NOW + VOID_WAIT_OLD_MS).toISOString());
    expect(nextVoidCheckAt(undefined, NOW)).toBe(new Date(NOW + VOID_WAIT_OLD_MS).toISOString());
    expect(nextVoidCheckAt("not a date", NOW)).toBe(new Date(NOW + VOID_WAIT_OLD_MS).toISOString());
    expect(VOID_WAIT_OLD_MS).toBeGreaterThan(VOID_WAIT_FRESH_MS);
  });

  it("a settled or failed void never records a wait", async () => {
    for (const [read, ask] of [[shipment("refunded"), null], [shipment("rejected"), null], [shipment(null), shipment("refunded")]]) {
      const { p, calls } = ports(read, ask);
      await runShipVoid(row({ created_at: ago(2 * HOUR) }), p, NOW);
      expect(calls).not.toContain("wait");
    }
    const { p, calls } = ports(shipment(null), null, { getShipment: async () => ({ ok: false, status: 500, body: null }) });
    expect(await runShipVoid(row(), p, NOW)).toBe("void_retry");
    expect(calls).not.toContain("wait");
  });

  it("the run reads the row's age and writes the wait as next_attempt_at on a still-waiting row", () => {
    const run = blankComments(readFileSync("supabase/functions/_shared/shipLabelRun.ts", "utf8"));
    const voids = run.slice(run.indexOf("async function runVoids("), run.indexOf("async function reconcileCaptures("));
    expect(voids).toContain(`.select("id, declutter_order_id, label_mode, provider_shipment_id, tracking_status, accepted_at, created_at")`);
    expect(voids).toMatch(/recordVoidWait: async \(id, nextAttemptAt\) => \{\s*const \{ error: e \} = await admin\.from\("shipments"\)\.update\(\{ next_attempt_at: nextAttemptAt \}\)\s*\.eq\("id", id\)\.eq\("label_state", "void_requested"\)/);
  });
});
