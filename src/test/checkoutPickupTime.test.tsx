/**
 * B110 (owner 11-01 11:44 AM; lead 1:14 PM): Buy now / accepted-offer checkout picks the pickup DAY and TIME before
 * paying. Porch = a 2-hour window ("3–5 PM"); a door pickup / meetup = an exact 30-minute time. The checkout sends
 * it (slot_start) to declutter-checkout, which passes it to declutter_start_checkout (20261101191500, PGlite proof
 * src/test/pglite/declutterCheckoutPickupTime.pglite.mjs) and closes an open page first when the time changed.
 * Pay waits on the pick while the seller has a time open; each way's details sit INSIDE its option.
 *
 * @mutate src/lib/declutter/pickupSlots.ts |         spans.set(s, Math.max(spans.get(s) ?? 0, Math.min(s + PORCH_WINDOW_MIN, wEnd))); |         spans.set(s, s + PORCH_WINDOW_MIN);
 * A3-65 (audit 7, 11-01): the last window slides back to end at the close, so every chip is 2 hours.
 * @mutate src/lib/declutter/pickupSlots.ts | const s = m + PORCH_WINDOW_MIN > wEnd ? Math.max(wStart, wEnd - PORCH_WINDOW_MIN) : m; | const s = m;
 * @mutate src/lib/declutter/pickupSlots.ts | Math.max(wStart, wEnd - PORCH_WINDOW_MIN) : m; | wEnd - PORCH_WINDOW_MIN : m;
 * @mutate src/lib/declutter/pickupSlots.ts |       for (let m = wStart; m + SLOT_MIN <= wEnd; m += PORCH_WINDOW_MIN) { |       for (let m = wStart; m + SLOT_MIN <= wEnd; m += SLOT_MIN) {
 * @mutate src/lib/declutter/api.ts |       : (handover === "porch" \|\| handover === "pickup_home" \|\| handover === "meetup") && slotStart ? { slot_start: slotStart } |       : false ? { slot_start: slotStart }
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const pickupTimeReady = !timedPickup \|\| pickupChoices.length === 0 \|\| pickupStart !== null; |   const pickupTimeReady = true;
 * @mutate supabase/functions/declutter-checkout/index.ts | slotChanged \|\| spotChanged \|\| bundleChanged \|\| pickupChanged \|\| feeChanged \|\| quoteChanged \|\| deliveryChanged)) { | slotChanged \|\| spotChanged \|\| bundleChanged \|\| feeChanged \|\| quoteChanged \|\| deliveryChanged)) {
 * @mutate supabase/functions/declutter-checkout/index.ts |   const slotStart = handover === "seller_delivery" \|\| PICKUP_TIMED.includes(handover) ? isoTime(body.slot_start) : null; |   const slotStart = handover === "seller_delivery" ? isoTime(body.slot_start) : null;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { porchWindowDays, pickupDays, type SellerWindow } from "@/lib/declutter/pickupSlots";
import { CheckoutPickupTime } from "@/components/declutter/CheckoutPickupTime";

const invoke = vi.fn(async (_fn: string, _opts: { body: Record<string, unknown> }) => ({ data: { url: "https://checkout.stripe.com/x" }, error: null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (fn: string, opts: { body: Record<string, unknown> }) => invoke(fn, opts) } } }));
// The checkout funnel ping is fire-and-forget through supabase.rpc; keep it off the network in a shared vitest run.
vi.mock("@/lib/declutter/funnel", () => ({ trackFunnel: () => {} }));
const lastBody = () => invoke.mock.calls[invoke.mock.calls.length - 1]?.[1].body;

const read = (p: string) => readFileSync(p, "utf8");
// Wed 2026-10-28 08:00 Chicago (CDT, UTC-5) = 13:00Z.
const now = Date.parse("2026-10-28T13:00:00Z");
const wed = (starts: string, ends: string): SellerWindow[] => [{ weekday: 3, starts, ends }];

describe("porchWindowDays: 2-hour porch windows", () => {
  it("steps 2 hours from the window's start; the last one slides back to end at the close (A3-65)", () => {
    const days = porchWindowDays(wed("09:00", "16:00"), now, null);
    expect(days[0].ymd).toBe("2026-10-28");
    expect(days[0].slots.map((s) => s.label)).toEqual(["9–11 AM", "11 AM–1 PM", "1–3 PM", "2–4 PM"]);
    expect(days[0].slots[0].iso).toBe("2026-10-28T14:00:00.000Z");
  });
  it("a door pickup keeps the 30-minute times (more chips than windows)", () => {
    expect(pickupDays(wed("09:00", "16:00"), now, null)[0].slots.length).toBe(14);
    expect(porchWindowDays(wed("09:00", "16:00"), now, null)[0].slots.length).toBeGreaterThan(3);
  });
  it("no window starts in the past", () => {
    const later = Date.parse("2026-10-28T17:30:00Z"); // 12:30 PM Chicago
    expect(porchWindowDays(wed("09:00", "16:00"), later, null)[0].slots.map((s) => s.label)).toEqual(["1–3 PM", "2–4 PM"]);
  });
  it("A3-65: Sat 9 AM-12 PM reads 9-11 AM and 10 AM-12 PM, every chip 2 hours; the slid chip starts at 10", () => {
    const days = porchWindowDays(wed("09:00", "12:00"), now, null);
    expect(days[0].slots.map((s) => s.label)).toEqual(["9–11 AM", "10 AM–12 PM"]);
    expect(days[0].slots[1].iso).toBe("2026-10-28T15:00:00.000Z");
  });
  it("A3-65: hours shorter than 2 hours keep their own length, never starting before they open", () => {
    expect(porchWindowDays(wed("09:00", "10:00"), now, null)[0].slots.map((s) => s.label)).toEqual(["9–10 AM"]);
    expect(porchWindowDays(wed("09:00", "11:00"), now, null)[0].slots.map((s) => s.label)).toEqual(["9–11 AM"]);
  });
});

describe("CheckoutPickupTime", () => {
  it("day chips, then that day's window chips; a tap picks the window's start", () => {
    const onPick = vi.fn();
    render(<CheckoutPickupTime days={porchWindowDays(wed("15:00", "17:00"), now, null)} porch value={null} onPick={onPick} />);
    expect(screen.getByText("When you'll pick it up")).toBeTruthy();
    expect(screen.getByText(/leaves it out on the porch/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "3–5 PM" }));
    expect(onPick).toHaveBeenCalledWith("2026-10-28T20:00:00.000Z");
  });
  // A3-54 (audit 11-01): with no time open the picker no longer vanishes; the buyer is told they book after paying,
  // within the 7 days, or the order is cancelled and refunded (Pay stays open: pickupTimeReady above).
  // @mutate src/components/declutter/CheckoutPickupTime.tsx |   if (days.length === 0) { |   if (days.length === 0) { return null;
  // Deep audit 11-22 #38: porch said "no open pickup times" while the door option right below listed times. Each way's
  // empty line names its own way, and no two ways share one, so none reads as "the seller has no times at all".
  // @mutate src/components/declutter/CheckoutPickupTime.tsx | {meetup ? t("dbuy.time.noneMeet") : porch ? t("dbuy.time.nonePorch") : t("dbuy.time.nonePickup")} | {meetup ? t("dbuy.time.noneMeet") : t("dbuy.time.nonePickup")}
  it("says what happens when the seller has no time open (the buyer books after paying, within 7 days)", () => {
    const ways = [
      { name: "porch", props: { porch: true }, says: /hasn.t set porch pickup times/ },
      { name: "door", props: { porch: false }, says: /no open pickup times at their door/ },
      { name: "meetup", props: { porch: false, meetup: true }, says: /no open meeting times/ },
    ] as const;
    const lines = ways.map((w) => {
      const r = render(<CheckoutPickupTime days={[]} value={null} onPick={() => {}} {...w.props} />);
      const text = r.container.querySelector("[data-checkout-no-times]")?.textContent ?? "";
      r.unmount();
      expect(text, w.name).toMatch(w.says);
      expect(text, w.name).toMatch(/After you pay, you have 7 days to book one with them, or the order is cancelled and refunded\.$/);
      return text;
    });
    expect(new Set(lines).size).toBe(ways.length);
    expect(lines[0]).toBe("The seller hasn't set porch pickup times this week. After you pay, you have 7 days to book one with them, or the order is cancelled and refunded.");
  });
});

describe("the checkout sends the pick", () => {
  beforeEach(() => invoke.mockClear());
  it("startCheckoutPayment carries slot_start for porch, door and meetup pickups", async () => {
    const { startCheckoutPayment } = await import("@/lib/declutter/api");
    await startCheckoutPayment("s1", "porch", "2026-10-28T20:00:00.000Z");
    expect(lastBody()).toMatchObject({ handover: "porch", slot_start: "2026-10-28T20:00:00.000Z" });
    await startCheckoutPayment("s1", "meetup", "2026-10-28T20:00:00.000Z");
    expect(lastBody()).toMatchObject({ handover: "meetup", slot_start: "2026-10-28T20:00:00.000Z" });
    await startCheckoutPayment("s1", "pickup_home", null);
    expect(lastBody()).not.toHaveProperty("slot_start");
  });
  it("Pay waits on the pick, and each way's details sit inside its option", () => {
    const s = [read("src/components/declutter/DeclutterTradeViews.tsx"), read("src/components/declutter/DeclutterPayForSeller.tsx")].join("\n");
    expect(s).toContain("const pickupTimeReady = !timedPickup || pickupChoices.length === 0 || pickupStart !== null;");
    expect(s).toMatch(/!placeReady \|\| !pickupTimeReady(\}| \|\|)/);
    const nest = s.indexOf("data-details-under={h}");
    const optionsEnd = s.indexOf("{offered.length === 0 && <NoWayWorks");
    for (const inner of ["<MeetupSpotPicker", "<CheckoutPickupTime", "<SellerDeliveryPicker", "<DropoffAddressField"]) {
      const at = s.indexOf(inner);
      expect(at, inner).toBeGreaterThan(nest);
      expect(at, inner).toBeLessThan(optionsEnd);
    }
  });
  it("declutter-checkout passes the time on and closes an open page when it changed", () => {
    const s = read("supabase/functions/declutter-checkout/index.ts");
    expect(s).toContain('const slotStart = handover === "seller_delivery" || PICKUP_TIMED.includes(handover) ? isoTime(body.slot_start) : null;');
    // Shipping S3 adds a changed quote to the same gate (quoteChanged).
    expect(s).toContain("slotChanged || spotChanged || bundleChanged || pickupChanged || feeChanged || quoteChanged || deliveryChanged)) {");
    expect(s).toContain("? { p_seller_id: sellerId, p_handover: handover, p_slot_start: slotStart }");
  });

  // B112 (B110 leftover 3): a changed pickup time is checked BEFORE the open page is closed, so a time the RPC would
  // refuse never costs the buyer that page (the other changes, porch/delivery/meetup, already pre-check).
  // @mutate supabase/functions/declutter-checkout/index.ts |       if (pickupChanged && slotStart) {\n        const refused = await pickupTimeRefused( |       if (false) {\n        const refused = await pickupTimeRefused(
  // @mutate supabase/functions/declutter-checkout/index.ts |   if (!end) return json({ error: "invalid_slot", hint: "Pick a time inside the seller's pickup times." }, 400); |   void end;
  // @mutate supabase/functions/declutter-checkout/index.ts |   if (!(t > now) \|\| t + 30 * 60_000 > now + 7 * 86_400_000) { |   if (false) {
  // @mutate supabase/functions/declutter-checkout/index.ts | p_order_id: orderId, p_seller: sellerId, p_handover: handover, p_start: slotStart, | p_order_id: orderId, p_seller: sellerId, p_handover: "pickup_home", p_start: slotStart,
  it("declutter-checkout checks a changed pickup time before it closes the open page", () => {
    const s = read("supabase/functions/declutter-checkout/index.ts");
    const fn = s.slice(s.indexOf("async function pickupTimeRefused("), s.indexOf("async function porchRefused("));
    expect(fn.length).toBeGreaterThan(200);
    // The rule is declutter_start_checkout's: ahead, inside 7 days, inside the order's hours (same handover).
    expect(fn).toContain("if (!(t > now) || t + 30 * 60_000 > now + 7 * 86_400_000) {");
    expect(fn).toContain('admin.rpc("declutter_checkout_pickup_end", {');
    expect(fn).toContain("p_order_id: orderId, p_seller: sellerId, p_handover: handover, p_start: slotStart,");
    expect(fn).toMatch(/if \(!end\) return json\(\{ error: "invalid_slot"/);
    // Called on a changed time, after the page is known open and BEFORE it is expired.
    const gate = s.indexOf("slotChanged || spotChanged || bundleChanged || pickupChanged || feeChanged || quoteChanged || deliveryChanged)) {");
    const call = s.indexOf("if (pickupChanged && slotStart) {\n        const refused = await pickupTimeRefused(admin, open.id");
    const close = s.indexOf("await stripeOf(open.stripe_checkout_session_id).checkout.sessions.expire(open.stripe_checkout_session_id);");
    expect(gate).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(gate);
    expect(close).toBeGreaterThan(call);
  });
});
