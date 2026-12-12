/**
 * Shipping S3 label worker (supabase/functions/_shared/shipLabelWorker.ts; Q2259, money review fixes 2, 7, 8, 13) and
 * the checkout's hold (declutter-checkout, stripe-webhook declutterCheckout.ts): a label already on the shipment is
 * reused, never re-bought; only the stored rate is bought, and only when not dearer; the label is recorded BEFORE the
 * capture; a label that cannot be bought RELEASES the hold; a provider error is a retry, never a release; live mode
 * is never touched; a shipped order's page is a manual-capture hold in test mode only, with its own Shipping line.
 *
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (existing.ok) return captureAfter(existing.label, "reused_captured"); |   if (false) return captureAfter(existing.label, "reused_captured");
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (!check.buy) return releaseHold(check.reason); |   if (!check.buy && false) return releaseHold(check.reason);
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (!read.ok) return retry(`read ${read.status}`); |   if (!read.ok) return releaseHold(`read ${read.status}`);
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (s.label_mode !== "test" && s.label_mode !== "live") return "skipped_unknown_mode";\n  if (!order \|\| order.status !== "paid" \|\| order.ship_capture !== "held" \|\| !order.stripe_payment_intent_id) {\n    return "skipped_not_held"; |   if (!order \|\| order.status !== "paid" \|\| order.ship_capture !== "held" \|\| !order.stripe_payment_intent_id) {\n    return "skipped_not_held";
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   const bought = await p.buyShipment(s.label_mode, s.provider_shipment_id, check.body); |   const bought = await p.buyShipment("test", s.provider_shipment_id, check.body);
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   const expect = { shipmentId: s.provider_shipment_id, mode: s.label_mode, quotedCents: s.quoted_cents }; |   const expect = { shipmentId: s.provider_shipment_id, mode: "test" as const, quotedCents: s.quoted_cents };
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (!(await p.rateBuyable(s.id, s.quoted_cents))) return releaseHold("over_collected_shipping"); |
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |     if (!recorded) return "skipped_not_held"; |
 * @mutate supabase/functions/declutter-checkout/index.ts |     if (q && (q as { label_mode?: unknown }).label_mode !== mode) return json({ error: "shipping_quote_mode_changed" }, 409); |
 * @mutate supabase/functions/declutter-checkout/index.ts | ...(handover === "ship" ? { capture_method: "manual" as const } : {}) }, | },
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |     shipHeld = pi.status === "requires_capture"; |     shipHeld = false;
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |     const closed = await p.closeReleased(s.declutter_order_id); |     const closed = "skipped";
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |     const captured = await p.capture(pi, s.declutter_order_id, amount); |     const captured = await p.capture(pi, s.declutter_order_id, 99999);
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |     const closed = await closeReleasedHoldRefund(supabase, paymentIntentId); |     const closed = "left";
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |       await closeReleasedHoldRefund(supabase, paymentIntentId);\n      logStep("Declutter ship hold already released" |       logStep("Declutter ship hold already released"
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |       seed: event.livemode !== true, |
 * @mutate supabase/functions/_shared/shipLabelRun.ts |     seed: labelMode === "test", |
 * @mutate supabase/functions/_shared/shipLabelRun.ts | stripe.paymentIntents.capture(pi, { amount_to_capture: amountCents }, | stripe.paymentIntents.capture(pi, {},
 * @mutate supabase/functions/_shared/shipLabelRun.ts |         stripe = stripeOf(s.label_mode);\n      } catch (e) {\n        // Not silent: record() puts it in the run's defect list, which pages ops; the next label still runs. |         stripe = stripeOf("test");\n      } catch (e) {\n        // Not silent: record() puts it in the run's defect list, which pages ops; the next label still runs.
 * @mutate supabase/functions/_shared/shipLabelRun.ts |       key = easypostKey(s.label_mode); |       key = easypostKey("test");
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (status === "succeeded") {\n    await p.setCapture(s.declutter_order_id, "captured"); |   if (status === "succeeded") {\n    await p.capture(pi, s.declutter_order_id, 1);
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (status === "canceled") return lost(); |
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |     if ((await p.capture(pi, s.declutter_order_id, amount)) === "hold_lost") return lost(); |     await p.capture(pi, s.declutter_order_id, amount);
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |   if (!order \|\| order.status !== "paid" \|\| order.ship_capture !== "held" \|\| !order.stripe_payment_intent_id) return "skipped_not_held"; |   if (!order \|\| !order.stripe_payment_intent_id) return "skipped_not_held";
 * @mutate supabase/functions/_shared/shipLabelWorker.ts |     `The card hold lapsed or was cancelled after the label was bought. ${voidLine(await p.requestVoid(s.id))}`,\n      { Order: s.declutter_order_id, Shipment: s.provider_shipment_id, PaymentIntent: pi });\n    return "capture_lost"; |     "The card hold lapsed.",\n      { Order: s.declutter_order_id, Shipment: s.provider_shipment_id, PaymentIntent: pi });\n    return "capture_lost";
 * @mutate supabase/functions/_shared/shipLabelRun.ts |   await reconcileCaptures(admin, stripeOf, record, counts); |
 * @mutate supabase/functions/_shared/shipLabelRun.ts |     .eq("label_state", "bought").in("declutter_order_id", [...byId.keys()]).limit(10); |     .eq("label_state", "claimed").in("declutter_order_id", [...byId.keys()]).limit(10);
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reconcileShipCapture, runShipLabel, type ClaimedShipment, type ReconcilePorts, type ShipLabelPorts, type ShipOrder } from "../../supabase/functions/_shared/shipLabelWorker";
import { blankComments } from "./helpers/blankNonCode";

const SHP = "shp_abc";
const claim = (over: Partial<ClaimedShipment> = {}): ClaimedShipment => ({
  id: "s1", declutter_order_id: "o1", label_mode: "test", provider_shipment_id: SHP, provider_rate_id: "rate_ga",
  quoted_cents: 733, attempts: 0, ...over,
});
const held: ShipOrder = { status: "paid", ship_capture: "held", stripe_payment_intent_id: "pi_1" };
const unbought = (rate = "7.33") => ({ id: SHP, mode: "test", rates: [{ id: "rate_ga", rate, currency: "USD" }], postage_label: null });
const bought = (rate = "7.33") => ({
  ...unbought(rate), postage_label: { label_url: "https://easypost-files.s3.amazonaws.com/l.pdf" }, tracking_code: "9400",
  selected_rate: { id: "rate_ga", rate, currency: "USD" },
});

function ports(over: Partial<ShipLabelPorts> = {}) {
  const calls: string[] = [];
  const p: ShipLabelPorts = {
    getShipment: async () => { calls.push("get"); return { ok: true, status: 200, body: unbought() }; },
    buyShipment: async () => { calls.push("buy"); return { ok: true, status: 200, body: bought() }; },
    rateBuyable: async () => { calls.push("buyable"); return true; },
    recordBought: async () => { calls.push("record"); return true; },
    recordFailed: async (_s, r) => { calls.push(`failed:${r}`); },
    recordRetry: async () => { calls.push("retry"); },
    captureAmount: async () => { calls.push("amount"); return 2485; },
    capture: async (_pi, _o, cents) => { calls.push(`capture:${cents}`); return "captured"; },
    release: async () => { calls.push("release"); },
    setCapture: async (_o, st) => { calls.push(`set:${st}`); },
    closeReleased: async () => { calls.push("close"); return "closed"; },
    page: async () => { calls.push("page"); },
    requestVoid: async () => { calls.push("void"); return true; },
    ...over,
  };
  return { p, calls };
}

describe("ship label worker", () => {
  it("buys the stored rate, records it, then captures", async () => {
    const { p, calls } = ports();
    expect(await runShipLabel(claim(), held, p)).toBe("bought_captured");
    expect(calls).toEqual(["get", "buyable", "buy", "record", "amount", "capture:2485", "set:captured"]);
  });
  it("a label already on the shipment is reused, never bought again", async () => {
    const { p, calls } = ports({ getShipment: async () => ({ ok: true, status: 200, body: bought() }) });
    expect(await runShipLabel(claim(), held, p)).toBe("reused_captured");
    expect(calls).not.toContain("buy");
  });
  it("a dearer rate releases the hold and buys nothing", async () => {
    const { p, calls } = ports({ getShipment: async () => ({ ok: true, status: 200, body: unbought("9.99") }) });
    expect(await runShipLabel(claim(), held, p)).toBe("released");
    // B114: the released order is closed (never left 'paid'), after the hold is gone.
    expect(calls).toEqual(expect.arrayContaining(["failed:dearer_than_paid", "release", "set:released", "close"]));
    expect(calls.indexOf("close")).toBeGreaterThan(calls.indexOf("release"));
    expect(calls).not.toContain("buy");
    expect(calls.some((c) => c.startsWith("capture"))).toBe(false);
  });
  it("captures exactly the amount the database names (a setup fee paid elsewhere stays uncaptured)", async () => {
    const { p, calls } = ports({ captureAmount: async () => { calls.push("amount"); return 2275; } });
    expect(await runShipLabel(claim(), held, p)).toBe("bought_captured");
    expect(calls).toContain("capture:2275");
  });
  it("the run sends amount_to_capture and closes a released order through the database", () => {
    const run = blankComments(readFileSync("supabase/functions/_shared/shipLabelRun.ts", "utf8"));
    expect(run).toContain(`stripe.paymentIntents.capture(pi, { amount_to_capture: amountCents },`);
    expect(run).toContain(`admin.rpc("declutter_ship_hold_released", { p_order_id: orderId })`);
    expect(run).toContain(`admin.rpc("declutter_ship_setup_fee_at_capture", { p_order_id: orderId })`);
  });
  it("the database's own budget check can refuse the buy", async () => {
    const { p, calls } = ports({ rateBuyable: async () => false });
    expect(await runShipLabel(claim(), held, p)).toBe("released");
    expect(calls).not.toContain("buy");
  });
  it("a provider error is a retry, never a release", async () => {
    const { p, calls } = ports({ getShipment: async () => ({ ok: false, status: 503, body: null }) });
    expect(await runShipLabel(claim(), held, p)).toBe("retry");
    expect(calls).not.toContain("release");
    const b = ports({ buyShipment: async () => ({ ok: false, status: 500, body: null }) });
    expect(await runShipLabel(claim(), held, b.p)).toBe("retry");
    expect(b.calls.some((c) => c.startsWith("capture"))).toBe(false);
  });
  it("OWN-10 live: a live claim buys and captures in live mode; a test-mode EasyPost answer for it is refused", async () => {
    const modes: string[] = [];
    const liveUnbought = { ...unbought(), mode: "live" };
    const liveBought = { ...bought(), mode: "live" };
    const { p, calls } = ports({
      getShipment: async (m) => { modes.push(`get:${m}`); calls.push("get"); return { ok: true, status: 200, body: liveUnbought }; },
      buyShipment: async (m) => { modes.push(`buy:${m}`); calls.push("buy"); return { ok: true, status: 200, body: liveBought }; },
    });
    expect(await runShipLabel(claim({ label_mode: "live" }), held, p)).toBe("bought_captured");
    expect(modes).toEqual(["get:live", "buy:live"]);
    expect(calls).toEqual(["get", "buyable", "buy", "record", "amount", "capture:2485", "set:captured"]);
    // A live claim whose shipment reads back in TEST mode (a mis-pasted key) is never bought on: the hold is released.
    const wrong = ports();
    expect(await runShipLabel(claim({ label_mode: "live" }), held, wrong.p)).toBe("released");
    expect(wrong.calls).not.toContain("buy");
    expect(wrong.calls.some((c) => c.startsWith("capture"))).toBe(false);
  });
  it("an unknown mode and an order not on hold are never touched", async () => {
    const { p, calls } = ports();
    expect(await runShipLabel(claim({ label_mode: "other" as never }), held, p)).toBe("skipped_unknown_mode");
    expect(await runShipLabel(claim(), { ...held, ship_capture: "captured" }, p)).toBe("skipped_not_held");
    expect(calls).toEqual([]);
  });
  it("a lost compare-and-set never captures", async () => {
    const { p, calls } = ports({ recordBought: async () => false });
    expect(await runShipLabel(claim(), held, p)).toBe("skipped_not_held");
    expect(calls.some((c) => c.startsWith("capture"))).toBe(false);
  });
});

describe("the shipped order's page is a test-mode card hold", () => {
  const checkout = blankComments(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8"));
  const hook = blankComments(readFileSync("supabase/functions/stripe-webhook/handlers/declutterCheckout.ts", "utf8"));
  it("declutter-checkout: the quote's mode must be the order's mode, manual capture, its own Shipping line, the total counts it", () => {
    // OWN-10 live (2026-12-11): shipping_test_only is gone; a quote priced in the other mode is refused instead.
    expect(checkout).not.toContain("shipping_test_only");
    expect(checkout).toContain(`if (q && (q as { label_mode?: unknown }).label_mode !== mode) return json({ error: "shipping_quote_mode_changed" }, 409);`);
    expect(checkout.indexOf("shipping_quote_mode_changed")).toBeLessThan(checkout.indexOf("let { row, refusal } = await startCheckout("));
    expect(checkout).toContain(`...(handover === "ship" ? { capture_method: "manual" as const } : {}) },`);
    expect(checkout).toMatch(/name: "Shipping"/);
    expect(checkout).toContain("order.items_cents + order.premium_cents + order.tax_cents + deliveryCents + shippingCents !== order.total_cents");
    expect(checkout).toContain("p_quote_id: quoteId");
  });
  it("the webhook records a hold only from a requires_capture PaymentIntent, and releases one the order does not take", () => {
    expect(hook).toContain(`shipHeld = pi.status === "requires_capture";`);
    expect(hook).toContain("await stripe.paymentIntents.cancel(paymentIntentId)");
    expect((hook.match(/shipHeld/g) ?? []).length).toBeGreaterThan(4);
  });
  it("a released hold's refund row is closed by the webhook, on first delivery and on a redelivery (20261101221604)", () => {
    expect(hook).toContain(`supabase.rpc("declutter_ship_hold_refund_released", { p_payment_intent_id: paymentIntentId })`);
    // Both branches: after the cancel, and the redelivery that finds the hold already cancelled.
    expect((hook.match(/await closeReleasedHoldRefund\(supabase, paymentIntentId\)/g) ?? []).length).toBe(2);
  });
  it("test-mode shipping alerts are digest-only (test data never pages the owner)", () => {
    expect(hook).toContain("seed: event.livemode !== true,");
    const run = blankComments(readFileSync("supabase/functions/_shared/shipLabelRun.ts", "utf8"));
    expect(run).toContain(`seed: labelMode === "test",`);
    expect((run.match(/page: pageWith\(s\.id, s\.label_mode\)/g) ?? []).length).toBe(3);
  });
});

// The crash reconcile (Q2259; the B113/B114 known gap): a crash after the label is recorded left the shipment
// 'bought' and the order 'held', which runShipLabel never reads again, so the order never became 'captured'.
describe("reconcileShipCapture: a 'bought' label whose order is still 'held'", () => {
  const row = { id: "s1", declutter_order_id: "o1", label_mode: "test" as const, provider_shipment_id: SHP };
  function rports(status: string, over: Partial<ReconcilePorts> = {}) {
    const calls: string[] = [];
    const p: ReconcilePorts = {
      intentStatus: async () => { calls.push("status"); return status; },
      captureAmount: async () => { calls.push("amount"); return 2485; },
      capture: async (_pi, o, cents) => { calls.push(`capture:${o}:${cents}`); return "captured"; },
      setCapture: async (_o, st) => { calls.push(`set:${st}`); },
      page: async () => { calls.push("page"); },
      requestVoid: async () => { calls.push("void"); return true; },
      ...over,
    };
    return { p, calls };
  }
  it("captured before the crash: marks the order captured and never captures again", async () => {
    const { p, calls } = rports("succeeded");
    expect(await reconcileShipCapture(row, held, p)).toBe("reconciled_captured");
    expect(calls).toEqual(["status", "set:captured"]);
  });
  it("crashed before the capture: captures the database's amount once (same order key), then marks it", async () => {
    const { p, calls } = rports("requires_capture");
    expect(await reconcileShipCapture(row, held, p)).toBe("captured_late");
    expect(calls).toEqual(["status", "amount", "capture:o1:2485", "set:captured"]);
  });
  it("a hold that cannot be captured pages ops and leaves the order held", async () => {
    const { p, calls } = rports("requires_capture", { capture: async () => "hold_lost" });
    expect(await reconcileShipCapture(row, held, p)).toBe("capture_lost");
    expect(calls).toContain("page");
    expect(calls.some((c) => c.startsWith("set:"))).toBe(false);
  });
  it("a cancelled hold pages ops; nothing captured, nothing marked", async () => {
    const { p, calls } = rports("canceled");
    expect(await reconcileShipCapture(row, held, p)).toBe("capture_lost");
    expect(calls).toEqual(["status", "void", "page"]);
  });
  it("a payment still processing waits for the next run", async () => {
    const { p, calls } = rports("processing");
    expect(await reconcileShipCapture(row, held, p)).toBe("reconcile_wait");
    expect(calls).toEqual(["status"]);
  });
  it("never touches a live label, an order already captured or released, or one not paid", async () => {
    for (const [r, o, want] of [
      [{ ...row, label_mode: "other" as never }, held, "skipped_unknown_mode"],
      [row, { ...held, ship_capture: "captured" }, "skipped_not_held"],
      [row, { ...held, ship_capture: "released" }, "skipped_not_held"],
      [row, { ...held, status: "expired" }, "skipped_not_held"],
      [row, null, "skipped_not_held"],
    ] as const) {
      const { p, calls } = rports("succeeded");
      expect(await reconcileShipCapture(r, o, p)).toBe(want);
      expect(calls).toEqual([]);
    }
  });
  it("the run reconciles after the label pass, over 'bought' rows of held paid ship orders, with the worker's capture", () => {
    const run = blankComments(readFileSync("supabase/functions/_shared/shipLabelRun.ts", "utf8"));
    expect(run.indexOf("await runClaimedLabels(")).toBeLessThan(run.indexOf("await reconcileCaptures("));
    expect(run).toContain(`.eq("status", "paid").eq("handover", "ship").eq("ship_capture", "held")`);
    expect(run).toContain(`.eq("label_state", "bought").in("declutter_order_id", [...byId.keys()])`);
    // OWN-10 live: both passes capture on the Stripe client of the row's own mode.
    expect((run.match(/capture: \(pi, orderId, amount\) => captureWith\(stripe!\)\(pi, orderId, amount\)/g) ?? []).length).toBe(2);
    expect((run.match(/stripe = stripeOf\(s\.label_mode\)/g) ?? []).length).toBe(2);
    expect(run).toContain("idempotencyKey: `declutter-ship-capture-${orderId}`");
  });
});
