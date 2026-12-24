/**
 * Fix queue 12-03, packet Q1-18 (Declutter: Helpr delivery and seller delivers). One test per finding, named by its id
 * (merged repeats share their finding's test: FTU-0972 / FTU-1261 with DEC-200, FTU-1263 / FTU-0997 with DEC-203).
 * The SQL halves are proven in PGlite: src/test/pglite/helprDeliveryHandoverRemindersEndReason.pglite.mjs (3x; red on
 * the bodies before 20261206151858 and on 5 planted defects) and the sweep's clock edges in
 * src/test/pglite/helprTaskSweepClock.pglite.mjs (TASK_REMIND_STRICT=1 red). This file reads the newest definitions.
 *
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |   if (notYet && !inHand) { |   if (notYet) {
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |   const pay = firstDeliveryPay(t.take_home_cents, feeCents); |   const pay = firstDeliveryPay(t.take_home_cents, 0);
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |           {feeKnown && <span className="text-ds-22 | {true && <span className="text-ds-22
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |   const feeNote = feeKnown && active && | const feeNote = false && active &&
 * @mutate src/components/declutter/DeclutterDeliverExplainer.tsx |   const feeLine = feeKnown && firstDeliveryPay(small, feeCents).feeTaken; |   const feeLine = false;
 * @mutate src/components/declutter/deliveryEndLine.ts |     if (t.payout_status === "failed") return tl("ddv.q118.endReturnedFailed"); |     if (t.payout_status === "failed") return confirmedPayLine(t.payout_status);
 * @mutate src/components/declutter/deliveryEndLine.ts |     case "buyer_collected":\n      return tl("ddv.q118.endBuyerCollected"); |     case "buyer_collected":\n      return tl("ddv.q118.endDamaged");
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |          AND t.handed_over_to IS NOT NULL AND t.handed_over_to = t.helpr_id THEN |          AND false THEN
 * @mutate supabase/migrations/20261206151858_helpr_delivery_handover_reminders_end_reason.sql |   IF t.handed_over_to IS NOT DISTINCT FROM v_uid THEN\n    IF p_lat | IF false THEN\n    IF p_lat
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |         PERFORM public.declutter_notify_strict(t.helpr_id, 'declutter_pickups', 'Pickup coming up', |         PERFORM public.declutter_notify(t.helpr_id, 'declutter_pickups', 'Pickup coming up',
 * @mutate supabase/migrations/20261206151858_helpr_delivery_handover_reminders_end_reason.sql |               WHEN t.status = 'failed' AND t.close_note = 'The buyer collected it from the Helpr' THEN 'buyer_collected' |               WHEN t.status = 'failed' AND t.close_note = 'The buyer collected it from the Helpr' THEN 'damaged'
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({
  open: [] as unknown[],
  openError: null as string | null,
  mine: [] as unknown[],
  feeCents: 0,
  feeKnown: true,
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/noHelpr", () => ({ fetchHelprNoShowReport: async () => null, fetchNoHelprChoice: async () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({
  useFirstPayoutFeeCents: () => state.feeCents,
  useFirstPayoutFeeKnown: () => state.feeKnown,
  useFirstPayoutFeeDollars: () => state.feeCents / 100,
  useJobTakeHomeFeeDollars: () => state.feeCents / 100,
}));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({ useHiredPayoutPrompt: () => ({ open: false, offer: async () => true, close: () => {} }) }));
vi.mock("@/components/busyAreas/BusyAreasCard", () => ({ BusyAreasCard: () => null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const read = { select: () => read, eq: () => read, maybeSingle: async () => ({ data: null, error: null }) };
  return { supabase: { rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => read } };
});
vi.mock("@/lib/helprTasks/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api");
  return {
    ...real,
    fetchTaskView: async () => null,
    fetchOpenTasks: async () => { if (state.openError) throw new Error(state.openError); return state.open; },
    fetchMyTasks: async () => state.mine,
    fetchMyRoute: async () => ({ stops: [], miles: 1, drive_minutes: 0, finish_at: null }),
    fetchMyVehicle: async () => ({ has_car: true, has_truck: false, second_person: false, photo_path: null }),
    fetchOpenCount: async () => null,
    fetchMyDeliveryStrikes: async () => 3,
    fetchTaskPickupWindows: async () => null,
    fetchSamePickupSlot: async () => null,
  };
});
vi.mock("@/lib/helprTasks/online", () => ({ fetchOnlineStatus: async () => null, isOnline: () => false, setOnline: vi.fn() }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));

import { DeliverView, confirmedPayLine } from "@/components/declutter/DeclutterDeliveryViews";
import { DeliverExplainer } from "@/components/declutter/DeclutterDeliverExplainer";
import { OpenTaskRow } from "@/components/declutter/DeliverOpenTaskRow";
import { myTaskEndLine } from "@/components/declutter/deliveryEndLine";
import { firstDeliveryPay } from "@/lib/declutter/firstDeliveryPay";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeliverFee } from "@/lib/i18n/enDeliverFee";
import { esDeliverFee } from "@/lib/i18n/esDeliverFee";
import type { MyTask, OpenTask } from "@/lib/helprTasks/api";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

function show(el: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);
}
const DEFS = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
const body = (fn: string) => blankSqlComments(DEFS.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const OPEN: OpenTask = {
  task_id: "t9", source_kind: "declutter_delivery", size: "small", title: "Lamp", pickup_area: "Mid-City", dropoff_area: "Baker, LA",
  trip_miles: 5, miles_to_pickup: 3, take_home_cents: 1200, open_until: "2099-10-18T15:00:00Z", latest_pickup_at: "2099-10-23T15:00:00Z",
};
const MINE = { task_id: "t1", size: "small", title: "Rug", pickup_area: "A", dropoff_area: "B", trip_miles: 2, take_home_cents: 1200, pickup_slot_start: null };

beforeEach(() => {
  state.open = [];
  state.openError = null;
  state.mine = [];
  state.feeCents = 0;
  state.feeKnown = true;
});

describe("DEC-198: 3 Declutter strikes never hide the deliveries a Helpr already has", () => {
  it("DEC-198: the strikes notice stands in place of 'Deliveries you can take'; the in-hand delivery and its card stay", async () => {
    state.openError = "declutter_strikes_blocked";
    state.mine = [{ ...MINE, status: "picked_up", payout_status: null }];
    show(<DeliverView />);
    expect(await screen.findByRole("heading", { name: enDeclSell["ddv.mine"] })).toBeInTheDocument();
    expect(await screen.findByText("Rug")).toBeInTheDocument();
    const near = screen.getByRole("region", { name: enDeclSell["ddv.nearAria"] });
    await waitFor(() => expect(near.textContent).toContain(enDeclSell["ddv.ny.closed"]));
    // No "go online" to be offered deliveries they can't take, and no sorting button.
    expect(screen.queryByRole("region", { name: "Get new deliveries as they come in" })).toBeNull();
    expect(screen.queryByRole("button", { name: enDeclSell["ddv.nearest"] })).toBeNull();
  });

  it("DEC-198: (control) without a refusal, Go online and the open list show", async () => {
    state.mine = [{ ...MINE, status: "picked_up", payout_status: null }];
    show(<DeliverView />);
    expect(await screen.findByRole("region", { name: "Get new deliveries as they come in" })).toBeInTheDocument();
    expect(screen.queryByText(enDeclSell["ddv.ny.closed"])).toBeNull();
  });

  it("DEC-198: with nothing in hand the page is the explainer and the notice, as before", async () => {
    state.openError = "declutter_strikes_blocked";
    state.mine = [{ ...MINE, status: "confirmed", payout_status: "succeeded" }];
    show(<DeliverView />);
    expect(await screen.findByText(enDeclSell["ddv.ny.closed"])).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: enDeclSell["ddv.mine"] })).toBeNull();
    expect(screen.queryByRole("heading", { name: enDeclSell["ddv.canTake"] })).toBeNull();
  });
});

describe("DEC-200 / FTU-0972 / FTU-1261: delivery pay says what the first payout really sends", () => {
  it("DEC-200: the first payout's figure is the pay less the one-time setup fee the server takes, never under $1", () => {
    expect(firstDeliveryPay(1200, 200)).toEqual({ cents: 1000, feeTaken: true });
    expect(firstDeliveryPay(1200, 0)).toEqual({ cents: 1200, feeTaken: false });
    // helpr_task_payout_take_setup_fee skips the fee when the payout would fall under $1.
    expect(firstDeliveryPay(250, 200)).toEqual({ cents: 250, feeTaken: false });
  });

  it("DEC-200: the open delivery card shows $10 and says why on a first delivery, $12 once the fee is paid", () => {
    state.feeCents = 200;
    const first = show(<ul><OpenTaskRow t={OPEN} /></ul>);
    expect(document.querySelector("[data-delivery-take-home]")?.textContent).toContain("$10");
    expect(document.querySelector("[data-delivery-setup-fee]")?.textContent).toBe("After the one-time $2 account setup fee, taken from your first payout only.");
    first.unmount();
    state.feeCents = 0;
    show(<ul><OpenTaskRow t={OPEN} /></ul>);
    expect(document.querySelector("[data-delivery-take-home]")?.textContent).toContain("$12");
    expect(document.querySelector("[data-delivery-setup-fee]")).toBeNull();
  });

  it("DEC-200: no figure until the fee is known (never a flash $2 too high)", () => {
    state.feeCents = 0;
    state.feeKnown = false;
    show(<ul><OpenTaskRow t={OPEN} /></ul>);
    expect(document.querySelector("[data-delivery-take-home]")?.textContent).not.toMatch(/\$/);
  });

  it("DEC-200: an in-hand delivery keeps its figure and says the fee comes out of the first payout; once the payout row exists, no note", async () => {
    state.feeCents = 200;
    state.mine = [{ ...MINE, status: "accepted", payout_status: null }, { ...MINE, task_id: "t2", title: "Desk", status: "confirmed", payout_status: "pending", amount_cents: 1000 }];
    show(<DeliverView />);
    await screen.findByText("Desk");
    const notes = document.querySelectorAll("[data-delivery-setup-fee]");
    expect(notes).toHaveLength(1);
    expect(notes[0].textContent).toBe("The one-time $2 account setup fee comes out of your first payout only.");
    expect(screen.getByText(/\$12 for you/)).toBeInTheDocument();
  });

  it("DEC-200: the explainer's example says the first one pays the fee less", () => {
    state.feeCents = 200;
    const a = show(<DeliverExplainer />);
    expect(document.querySelector("[data-deliver-pay-fee]")?.textContent).toBe("Your first delivery pays $2 less, for the one-time account setup fee.");
    a.unmount();
    state.feeCents = 0;
    show(<DeliverExplainer />);
    expect(document.querySelector("[data-deliver-pay-fee]")).toBeNull();
  });

  it("DEC-200: the example names the delivery, never reads as the first tip (Spanish agrees with entrega, not propinas)", () => {
    expect(enDeliverFee["ddv.q118.feeExample"]).toBe("Your first delivery pays {fee} less, for the one-time account setup fee.");
    expect(esDeliverFee["ddv.q118.feeExample"]).toBe("Su primera entrega le paga {fee} menos, por la tarifa única de configuración de la cuenta.");
    expect(esDeliverFee["ddv.q118.feeExample"]).not.toMatch(/^La primera/);
  });

  it("DEC-200: every new line is in Spanish too", () => {
    for (const k of ["ddv.q118.feeOpen", "ddv.q118.feeMine", "ddv.q118.feeExample"] as const) {
      expect(esDeliverFee[k]).toBeTruthy();
      expect(esDeliverFee[k]).toContain("{fee}");
      expect(enDeliverFee[k]).toContain("{fee}");
    }
  });
});

describe("DEC-201: a finished delivery says how it really ended", () => {
  const line = (t: Partial<MyTask>) => myTaskEndLine({ status: "failed", payout_status: null, end_reason: null, ...t } as MyTask, confirmedPayLine);
  it("DEC-201: each of the four 'failed' endings, the paid return, and anything else", () => {
    expect(line({ end_reason: "damaged" })).toBe("Decided as damaged in delivery. Not paid.");
    expect(line({ end_reason: "helpr_fault" })).toBe("Louisiana Helpr decided it wasn't finished because of you. Not paid.");
    expect(line({ end_reason: "buyer_collected" })).toBe("The buyer collected it from you. Not paid.");
    expect(line({ end_reason: "back_with_seller" })).toBe("Back with the seller. Not paid.");
    expect(line({ end_reason: null })).toBe("Closed. Not paid.");
    expect(line({ status: "confirmed", end_reason: "returned_paid", payout_status: "pending" })).toBe("Taken back to the seller. You're paid for the trip.");
    expect(line({ status: "confirmed", end_reason: null, payout_status: "succeeded" })).toBe(confirmedPayLine("succeeded"));
    // FTU-1285 (Q5-18): a cancelled delivery says so; any other end says no pay.
    expect(line({ status: "cancelled" })).toBe("Cancelled. The sale was cancelled, so you don't need to go, and there's no pay.");
    expect(line({ status: "unfilled" })).toBe("Closed. No pay.");
    for (const k of ["endDamaged", "endHelprFault", "endBuyerCollected", "endBackWithSeller", "endReturnedPaid", "endClosedUnpaid"] as const) {
      expect(esDeclSell[`ddv.q118.${k}`]).toBeTruthy();
    }
  });

  it("DEC-201: a paid return whose payout failed, covered a debt or is held never starts with \"Delivered.\"", () => {
    const back = (payout_status: MyTask["payout_status"]) => line({ status: "confirmed", end_reason: "returned_paid", payout_status });
    expect(back("failed")).toBe("Taken back to the seller. Your pay for the trip didn't go through yet. Check that your payout account is set up.");
    expect(back("nothing_due")).toBe("Taken back to the seller. This pay covered what you owed, so nothing is sent.");
    expect(back("held_for_review")).toBe("Taken back to the seller. Your pay is on hold while our team checks something.");
    for (const st of ["failed", "nothing_due", "held_for_review", "pending", "succeeded", "settled_by_hand", null] as const) {
      expect(back(st)).toMatch(/^Taken back to the seller\./);
    }
    for (const k of ["endReturnedFailed", "endReturnedNothingDue", "endReturnedHeld"] as const) {
      expect(esDeclSell[`ddv.q118.${k}`]).toMatch(/^Se le devolvió al vendedor\./);
    }
  });

  it("DEC-201: the card shows it", async () => {
    state.mine = [{ ...MINE, status: "failed", payout_status: null, end_reason: "buyer_collected", ended_at: "2099-10-20T15:00:00Z" }];
    show(<DeliverView />);
    expect(await screen.findByText("The buyer collected it from you. Not paid.")).toBeInTheDocument();
    expect(screen.queryByText(/damaged/)).toBeNull();
  });

  it("DEC-201: helpr_my_tasks returns end_reason from each closing path's close_note", () => {
    const b = body("helpr_my_tasks");
    expect(b).toContain("ended_at timestamptz, amount_cents integer, end_reason text)");
    expect(b).toContain("WHEN t.status = 'failed' AND t.close_note = 'Damaged in delivery' THEN 'damaged'");
    expect(b).toContain("WHEN t.status = 'failed' AND t.close_note = 'Decided as the Helpr''s fault' THEN 'helpr_fault'");
    expect(b).toContain("WHEN t.status = 'failed' AND t.close_note = 'The buyer collected it from the Helpr' THEN 'buyer_collected'");
    expect(b).toContain("WHEN t.status = 'failed' AND t.close_note = 'The Helpr could not finish' THEN 'back_with_seller'");
    expect(b).toContain("WHEN t.status = 'confirmed' AND t.delivered_at IS NULL AND t.returned_at IS NOT NULL THEN 'returned_paid'");
    // Every close_note a closing path writes with status 'failed' is one of the four above.
    const notes = new Set<string>();
    for (const fn of DEFS.keys()) {
      for (const m of body(fn).matchAll(/SET status = 'failed'[^;]*?close_note = '((?:[^']|'')*)'/g)) notes.add(m[1]);
    }
    expect(notes.size).toBeGreaterThan(3);
    expect([...notes].sort()).toEqual(["Damaged in delivery", "Decided as the Helpr''s fault", "The Helpr could not finish", "The buyer collected it from the Helpr"]);
  });
});

describe("DEC-196: a delivery the seller handed over is never a no-show", () => {
  it("DEC-196: the sweep's handed-over branch comes before the strike and re-post, and gives neither", () => {
    const s = body("helpr_task_sweep");
    const handed = s.indexOf("AND t.handed_over_to IS NOT NULL AND t.handed_over_to = t.helpr_id THEN");
    const strike = s.indexOf("PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id, 'Did not pick up");
    expect(handed).toBeGreaterThan(0);
    expect(strike).toBeGreaterThan(handed);
    const branch = s.slice(handed, s.indexOf("ELSIF", handed));
    expect(branch).toContain("'Tap Picked up on this delivery'");
    expect(branch).not.toMatch(/helpr_task_give_job_strike|helpr_task_reopen|INSERT INTO public\.declutter_problems/);
  });

  it("DEC-196: Picked up takes the photo at any distance once handed over to this Helpr, and keeps 200 m otherwise", () => {
    const p = body("helpr_task_picked_up");
    expect(p).toMatch(/IF t\.handed_over_to IS NOT DISTINCT FROM v_uid THEN IF p_lat IS NOT NULL .*? ELSE IF p_lat IS NULL OR p_lng IS NULL .*?RAISE EXCEPTION 'location_required'.*?IF v_m IS NULL OR v_m > 200 THEN RAISE EXCEPTION 'not_at_pickup'/);
    expect(p).toContain("'; the seller handed it over'");
    expect(existsSync(resolve(process.cwd(), "src/test/pglite/helprDeliveryHandoverRemindersEndReason.pglite.mjs"))).toBe(true);
  });
});

describe("DEC-203 / FTU-1263 / FTU-0997: Helpr pickups are reminded", () => {
  it("DEC-203: 24 h and 1 h reminders to the Helpr and the seller, strict, after the mark, for one Helpr and pickup time", () => {
    const s = body("helpr_task_sweep");
    const mark = s.indexOf("SET pickup_reminded_for = v_key,");
    const helpr = s.indexOf("PERFORM public.declutter_notify_strict(t.helpr_id, 'declutter_pickups', 'Pickup coming up',", mark);
    const seller = s.indexOf("PERFORM public.declutter_notify_strict(t.pickup_contact_id, 'declutter_pickups', 'Helpr pickup coming up',", helpr);
    expect(mark).toBeGreaterThan(0);
    expect(helpr).toBeGreaterThan(mark);
    expect(seller).toBeGreaterThan(helpr);
    expect(s.slice(mark, seller)).not.toMatch(/EXCEPTION\s+WHEN/);
    expect(s.indexOf("EXCEPTION WHEN OTHERS THEN", seller)).toBeGreaterThan(seller);
    expect(s).toContain("v_key := t.helpr_id::text || '@' || extract(epoch FROM t.pickup_slot_start)::bigint::text;");
    expect(s).toContain("v_h := CASE WHEN t.pickup_slot_start <= now() + interval '1 hour' THEN 1 ELSE 24 END;");
    expect(s).toContain("AND x.is_seed IS NOT TRUE");
    // Titles fit a lock screen (F508, 40 characters).
    for (const title of ["Pickup coming up", "Helpr pickup coming up", "Tap Picked up on this delivery"]) expect(title.length).toBeLessThanOrEqual(40);
  });
});
