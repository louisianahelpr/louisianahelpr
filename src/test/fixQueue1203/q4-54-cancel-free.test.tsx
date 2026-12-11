/**
 * Fix queue 12-03, packet Q4-54, DEC-383 (Declutter small call S3): a booked free pickup can be called off by either
 * side before its time, with no strike. The SQL runs verbatim in PGlite:
 *   src/test/pglite/q454CancelFreePickup.pglite.mjs   ALL PASS; 15 FAIL with NEW_MIGRATION=skip
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.status === "paid" && !problem && !noShowWaiting && isFreeClaim(order) && <CancelFreePickup | {false && <CancelFreePickup
 * @mutate src/components/declutter/DeclutterCancelFreePickup.tsx |   if (freePickupTimeCame(booking)) return null; |
 * @mutate src/components/declutter/DeclutterCancelFreePickup.tsx |             onClick={() => cancel.mutate(false)} data-cancel-free-gone=""> |             onClick={() => cancel.mutate(true)} data-cancel-free-gone="">
 * @mutate supabase/migrations/20261211180000_q4_54_cancel_free_pickup_review_fixes.sql |   WHEN (OLD.status IN ('reserved', 'sold', 'withdrawn') AND | WHEN (OLD.status IN ('reserved') AND
 * @mutate supabase/migrations/20261211180000_q4_54_cancel_free_pickup_review_fixes.sql |     CASE WHEN v_side = 'seller' THEN 'seller_backed_out' ELSE 'buyer_cancelled' END, NULL, NULL, NULL); |     CASE WHEN v_side = 'seller' THEN 'seller_backed_out' ELSE 'buyer_cancelled' END, v_side, 'cancelled', NULL);
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn(async () => ({ data: { result: "cancelled", side: "buyer", back_up: true }, error: null })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { CancelFreePickup, freePickupTimeCame } from "@/components/declutter/DeclutterCancelFreePickup";
import type { MyBooking } from "@/lib/declutter/handover";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";

const root = process.cwd();
function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}
const later = { slot_start: new Date(Date.now() + 86_400_000).toISOString(), pickup_day: null } as unknown as MyBooking;
afterEach(() => { cleanup(); rpc.mockClear(); });

describe("Q4-54 DEC-383 cancel a booked free pickup", () => {
  it("DEC-383: the picked asker can cancel before the time, with a sheet that says no strike", async () => {
    wrap(<CancelFreePickup orderId="o1" side="buyer" booking={later} />);
    fireEvent.click(screen.getByRole("button", { name: "Can't make it? Cancel this pickup" }));
    expect(await screen.findByText("Cancel your free pickup?")).toBeInTheDocument();
    expect(screen.getByText(/No strike, and nothing was charged\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep my pickup" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel pickup" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("declutter_cancel_free_pickup", { p_order_id: "o1", p_back_up: true }));
  });

  it("DEC-383: the giver chooses Put it back up or It's gone", async () => {
    wrap(<CancelFreePickup orderId="o2" side="seller" booking={later} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel this pickup" }));
    expect(await screen.findByText("Cancel this free pickup?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep the pickup" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "It's gone" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("declutter_cancel_free_pickup", { p_order_id: "o2", p_back_up: false }));
    cleanup();
    rpc.mockClear();
    wrap(<CancelFreePickup orderId="o3" side="seller" booking={later} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel this pickup" }));
    fireEvent.click(await screen.findByRole("button", { name: "Put it back up" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("declutter_cancel_free_pickup", { p_order_id: "o3", p_back_up: true }));
  });

  it("DEC-383: a giver who is out of Declutter is told the item stayed down, not that it is back up", async () => {
    const { toast } = await import("sonner");
    rpc.mockResolvedValueOnce({ data: { result: "cancelled", side: "seller", back_up: false }, error: null });
    wrap(<CancelFreePickup orderId="o4" side="seller" booking={later} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel this pickup" }));
    fireEvent.click(await screen.findByRole("button", { name: "Put it back up" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(enDeclBuy["dfc.stayedDown"]));
  });

  it("DEC-383: Spanish no-strike copy says no falta, not the idiom sin falta", () => {
    expect(esDeclPanels["dfc.buyer.body"]).toContain("No recibe ninguna falta");
    expect(esDeclPanels["dfc.seller.body"]).toContain("No recibe ninguna falta");
    expect(esDeclPanels["dfc.buyer.body"] + esDeclPanels["dfc.seller.body"]).not.toMatch(/Sin falta/);
  });

  it("DEC-383: once the pickup time has come, no cancel (a miss is a no-show then), as the server says", () => {
    const now = Date.parse("2026-12-10T18:00:00Z"); // noon in Louisiana
    expect(freePickupTimeCame({ slot_start: "2026-12-10T17:59:00Z", pickup_day: null }, now)).toBe(true);
    expect(freePickupTimeCame({ slot_start: "2026-12-10T19:00:00Z", pickup_day: null }, now)).toBe(false);
    expect(freePickupTimeCame({ slot_start: null, pickup_day: "2026-12-10" }, now)).toBe(true);
    expect(freePickupTimeCame({ slot_start: null, pickup_day: "2026-12-11" }, now)).toBe(false);
    expect(freePickupTimeCame(null, now)).toBe(false);
    const past = { slot_start: new Date(Date.now() - 60_000).toISOString(), pickup_day: null } as unknown as MyBooking;
    wrap(<CancelFreePickup orderId="o1" side="buyer" booking={past} />);
    expect(screen.queryByRole("button", { name: "Can't make it? Cancel this pickup" })).toBeNull();
  });

  it("DEC-383: the free order card shows it, and the server lets either side cancel with no strike", () => {
    const views = blankComments(readFileSync(join(root, "src/components/declutter/DeclutterHandoverViews.tsx"), "utf8"));
    expect(views).toContain('{order.status === "paid" && !problem && !noShowWaiting && isFreeClaim(order) && <CancelFreePickup orderId={order.orderId} side={order.side} booking={booking} />');
    const defs = effectiveDefs(join(root, "supabase/migrations"));
    const def = defs.get("declutter_cancel_free_pickup");
    expect(def?.file).toBe("20261211180000_q4_54_cancel_free_pickup_review_fixes.sql");
    const body = blankSqlComments(def?.stmt ?? "");
    // No strike side and no strike reason: nobody gets a strike or a pause.
    expect(body).toMatch(/declutter_close_paid_order\(o\.id,\s*CASE WHEN v_side = 'seller' THEN 'seller_backed_out' ELSE 'buyer_cancelled' END, NULL, NULL, NULL\)/);
    expect(body).toContain("o.paid_with IS DISTINCT FROM 'free'");
    // Review fixes: banned caller, trade orders, open problem, and the shared lock order.
    expect(body).toContain("public.is_caller_banned()");
    expect(body).toContain("c.source = 'swap'");
    expect(body).toMatch(/p\.order_id = o\.id AND p\.status = 'open'[\s\S]*RAISE EXCEPTION 'problem_open'/);
    expect(body).toContain("o := public.declutter_lock_order(p_order_id)");
    expect(body).toContain("NOT public.declutter_seller_out(o.seller_id)");
    expect(body).toContain("RAISE EXCEPTION 'free_pickup_time_came'");
    // The others who asked reopen when a booked free item comes back up (sold or withdrawn -> live), not only reserved.
    const mig = blankSqlComments(readFileSync(join(root, "supabase/migrations/20261211180000_q4_54_cancel_free_pickup_review_fixes.sql"), "utf8"));
    expect(mig).toMatch(/WHEN \(OLD\.status IN \('reserved', 'sold', 'withdrawn'\) AND NEW\.status = 'live' AND NEW\.current_price_cents = 0\)/);
    // Words for every refusal, in both languages.
    expect(RPC_ERROR_COPY.declutter_cancel_free_pickup).toMatchObject({ free_pickup_time_came: DECLUTTER_ERROR_COPY.free_pickup_time_came,
      no_show_waiting: DECLUTTER_ERROR_COPY.no_show_waiting, account_restricted: DECLUTTER_ERROR_COPY.account_restricted,
      problem_open: DECLUTTER_ERROR_COPY.problem_open, order_not_paid: DECLUTTER_ERROR_COPY.order_not_paid });
    expect(DECLUTTER_ERROR_COPY.free_pickup_time_came).toBe(enDeclErrors["de.free_pickup_time_came"]);
    expect(esDeclErrors["de.free_pickup_time_came"]).toMatch(/no se puede cancelar/);
    const keys = Object.keys(enDeclBuy).filter((k) => k.startsWith("dfc.")) as (keyof typeof enDeclBuy)[];
    expect(keys.length).toBe(13);
    for (const k of keys) {
      expect(esDeclPanels[k], k).toBeTruthy();
      expect(esDeclPanels[k]).not.toBe(enDeclBuy[k]);
      expect(enDeclBuy[k]).not.toMatch(/—|!/);
    }
  });
});
