/**
 * Fix queue 12-03, packet Q1-06 (Declutter: free items and porch / door pickups). One test per finding, each named by its
 * id. The SQL behaviour is proved red/green in PGlite (each applies its migration 3x; NEW_MIGRATION=skip runs the old
 * bodies and fails):
 *   DEC-155, DEC-156, DEC-381  src/test/pglite/declutterPorchNoShowAndFreePause.pglite.mjs (skip -> 19 FAIL)
 *   DEC-159, DEC-160           src/test/pglite/declutterDoorPlaceAndQuietPorch.pglite.mjs (skip -> 6 FAIL)
 *   DEC-158 (server half)      src/test/pglite/declutterNoOpenTimesNoStrike.pglite.mjs
 *   DEC-158 review follow-up   src/test/pglite/declutterOpenSlotCountsFromSave.pglite.mjs (skip -> 2 FAIL)
 * Review follow-ups (12-03): DEC-160's alert names the order + Waiting orders (declutterDoorPlaceAndQuietPorch, and
 * NEW_MIGRATION=skip-review is red), DEC-155's missed porch photo in the admin case (declutterAdminMissedPorchPhoto),
 * DEC-159's booked notice names the door place (declutterBookedNoticeNamesDoorPlace); DEC-158 / FTU-1144's seller line.
 * Here: the live (newest) bodies keep those lines, and the screens say and show what the server now does.
 *
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |     IF h.set_out_at IS NULL THEN\n      RAISE EXCEPTION 'porch_photo_first' |     IF false THEN\n      RAISE EXCEPTION 'porch_photo_first'
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |              set_out_at = NULL, set_out_photo_path = NULL, set_out_note = NULL, set_out_distance_m = NULL\n       WHERE order_id = o.id; |              set_out_note = NULL\n       WHERE order_id = o.id;
 * @mutate supabase/migrations/20261203175522_declutter_porch_no_show_and_free_pause.sql |                               OR h.missed_set_out_photo_path = p_name)) | ))
 * @mutate supabase/migrations/20261211212901_declutter_shipping_live_labels.sql |     IF p_reason = 'buyer_no_show' AND o.buyer_id IS NOT NULL\n | IF false\n
 * @mutate supabase/migrations/20261203175522_declutter_porch_no_show_and_free_pause.sql | DROP TRIGGER IF EXISTS trg_declutter_orders_free_pause_on_no_show ON public.declutter_orders; |
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |              ELSE format('The buyer comes for %s at %s %s, at %s. Have it ready at the door.', v_what, v_at, v_day, v_place) END, |              ELSE format('The buyer comes for %s at %s %s. Have it ready at the door.', v_what, v_at, v_day) END,
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |        AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '72 hours' <= now() |        AND false
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |        AND o.is_seed IS NOT TRUE\n |
 * @mutate supabase/migrations/20261228061203_dbu09_porch_reminders_say_a_step_that_works.sql |         IF public.declutter_order_had_open_slot(o.id) THEN |         IF true THEN
 * @mutate supabase/migrations/20261203222802_declutter_open_slot_counts_times_from_their_save.sql |        AND (v_live_from IS NULL OR s.t >= v_live_from)); |        );
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (order.side === "seller" && order.handover === "porch" && !handover.data?.set_out_at) { |   if (false) {
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | noTimes={order.side === "buyer" ? | noTimes={order.handover === "porch" && order.side === "buyer" ?
 * @mutate src/components/declutter/DeclutterPickupWindows.tsx |       : noTimes ? t("dbuy.time.noneOpen")\n | \n
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {order.handover === "pickup_home" && order.side === "seller" && <OrderPorchPlace | {false && <OrderPorchPlace
 * @mutate src/components/declutter/DeclutterPorchPlaces.tsx |       {door ? t("ppk.doorPlace") : t("ppk.orderPlace")} |       {t("ppk.orderPlace")}
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |       PERFORM public.declutter_notice_ref(q.id);\n |
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |         '/admin?view=declutter&order=' \|\| q.id::text); |         '/admin');
 * @mutate supabase/migrations/20261203201745_declutter_quiet_porch_alert_names_the_order.sql |        AND h.seller_confirmed_at IS NULL AND h.no_show_reported_at IS NULL |        AND h.no_show_reported_at IS NULL
 * @mutate supabase/migrations/20261213073124_dec604_admin_open_problems_one_read.sql |            h.missed_set_out_photo_path,\n |            NULL::text,\n
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |            CASE WHEN v_place IS NULL THEN '' ELSE ', at ' \|\| v_place END, |            '',
 * @mutate src/components/admin/settings/DeclutterProblemCase.tsx |   if (d.missed_set_out_photo_path) { |   if (false) {
 * @mutate src/components/declutter/DeclutterBookingPanel.tsx | return frozen ? null : <SellerNoOpenTimes orderId={order.orderId} porch={porch} />; | return null;
 * @mutate src/components/admin/settings/DeclutterWaitingOrdersCard.tsx | linked={o.order_id === linked} | linked={false}
 * @mutate src/components/admin/AdminDeclutter.tsx | <div id="dcl-waiting"><DeclutterWaitingOrdersCard includeTest={showTest} /></div> |
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const fx = vi.hoisted(() => ({
  handover: {} as Record<string, unknown>,
  windows: { windows: [] as unknown[], latestPickupAt: null as string | null },
  place: null as null | { label: string | null; area: string; address: string | null },
  waiting: [] as unknown[] | null,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async () => fx.handover,
  fetchOrderPickupWindows: async () => fx.windows,
  reportNoShow: vi.fn(),
  handoverPhotoUrl: async (path: string) => `https://signed.test/${path}`,
}));
vi.mock("@/lib/declutter/adminProblemCase", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/adminProblemCase")>()),
  fetchProblemCase: async () => null,
  fetchWaitingOrders: async () => fx.waiting,
}));
// FTU-0850: no pickup spot is waiting to be confirmed here (src/test/fixQueue1203/own-3.test.tsx covers one that is).
vi.mock("@/lib/declutter/confirmSpot", async (orig) => ({ ...(await orig<object>()), fetchUnconfirmedSpots: async () => [] }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()),
  fetchOrderPorchPlace: async () => fx.place,
}));

import { NoShowButton } from "@/components/declutter/DeclutterNoShowAnswer";
import { PickupSlotPicker } from "@/components/declutter/DeclutterPickupWindows";
import { OrderPorchPlace } from "@/components/declutter/DeclutterPorchPlaces";
import { BookingPanel } from "@/components/declutter/DeclutterBookingPanel";
import { ProblemCaseView } from "@/components/admin/settings/DeclutterProblemCase";
import { DeclutterWaitingOrdersCard } from "@/components/admin/settings/DeclutterWaitingOrdersCard";
import type { AdminProblemDetail } from "@/lib/declutter/handover";
import { MemoryRouter } from "react-router-dom";
import { STORAGE_REFERENCE_COLUMNS } from "../../../scripts/lib/storageRefs.mjs";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enPorchPlaces } from "@/lib/i18n/enPorchPlaces";
import { esPorchPlaces } from "@/lib/i18n/esPorchPlaces";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));
/** The live body of a SQL function (comments blanked, whitespace folded). */
const body = (name: string) => {
  const stmt = blankSqlComments(DEFS.get(name)?.stmt ?? "");
  const m = /\bAS\s+\$\w*\$/i.exec(stmt);
  return m ? stmt.slice(m.index).replace(/\s+/g, " ") : "";
};
const src = (f: string) => blankComments(readFileSync(f, "utf8")).replace(/\s+/g, " ");
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const order = (o: Partial<PaidOrder> = {}): PaidOrder => ({
  orderId: "o1", side: "seller", handover: "porch", status: "paid", deliveryTaskId: null,
  lines: [{ price_cents: 2000 } as PaidOrder["lines"][number]], ...o,
});
const longAgo = new Date(Date.now() - 3 * 3600_000).toISOString();

beforeEach(() => {
  cleanup();
  fx.handover = {};
  fx.windows = { windows: [], latestPickupAt: null };
  fx.place = null;
  fx.waiting = [];
  window.history.replaceState(null, "", "/");
});

describe("fix queue 12-03 Q1-06", () => {
  it("DEC-156 a porch seller can't report a missed pickup before the porch photo is in", async () => {
    // Server: the porch seller branch refuses before set_out_at, and the refusal has words in both languages.
    const fn = body("declutter_report_no_show");
    const branch = fn.slice(fn.indexOf("IF o.handover = 'porch' AND v_side = 'seller' THEN"), fn.indexOf("ELSIF o.handover = 'porch' AND v_side = 'buyer'"));
    expect(branch).toContain("IF h.set_out_at IS NULL THEN RAISE EXCEPTION 'porch_photo_first'");
    expect(DECLUTTER_ERROR_COPY.porch_photo_first).toMatch(/Post the porch photo/);
    expect(RPC_ERROR_COPY.declutter_report_no_show?.porch_photo_first).toBe(DECLUTTER_ERROR_COPY.porch_photo_first);
    expect(enDeclErrors["de.porch_photo_first"]).toBeTruthy();
    expect(esDeclErrors["de.porch_photo_first"]).toBeTruthy();
    expect(esDeclPanels["dns.porchPhotoFirst"]).toBeTruthy();
    // Screen: no "They didn't show" for the porch seller until the photo is in; the line says why.
    fx.handover = { set_out_at: null, no_show_reported_at: null, seller_confirmed_at: null };
    wrap(<NoShowButton order={order()} slotStart={longAgo} who="Ann" />);
    expect(await screen.findByText(enDeclBuy["dns.porchPhotoFirst"])).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
    cleanup();
    fx.handover = { set_out_at: longAgo, no_show_reported_at: null, seller_confirmed_at: null };
    wrap(<NoShowButton order={order()} slotStart={longAgo} who="Ann" />);
    expect(await screen.findByRole("button", { name: "They didn't show" })).toBeInTheDocument();
    cleanup();
    // A door seller never waits for a porch photo.
    fx.handover = { set_out_at: null, no_show_reported_at: null, seller_confirmed_at: null };
    wrap(<NoShowButton order={order({ handover: "pickup_home" })} slotStart={longAgo} who="Ann" />);
    expect(await screen.findByRole("button", { name: "They didn't show" })).toBeInTheDocument();
  });

  it("DEC-155 the seller's missed-porch report clears the old porch photo for the rebooked pickup and keeps it as evidence", () => {
    const fn = body("declutter_report_no_show");
    const miss = fn.slice(fn.indexOf("IF b.buyer_missed_at IS NULL"), fn.indexOf("RETURN jsonb_build_object('result', 'buyer_may_rebook')"));
    expect(miss).toContain("IF o.handover = 'porch' THEN UPDATE public.declutter_handovers SET missed_set_out_photo_path = COALESCE(set_out_photo_path, missed_set_out_photo_path), set_out_at = NULL, set_out_photo_path = NULL, set_out_note = NULL, set_out_distance_m = NULL WHERE order_id = o.id;");
    // The archived photo stays attached, so the uploader's DELETE policy can't remove the evidence.
    expect(body("declutter_handover_photo_unattached")).toContain("OR h.missed_set_out_photo_path = p_name");
    // Every reader that treats a porch order as "out" reads set_out_at / set_out_photo_path, which are now cleared.
    expect(body("declutter_confirm_handover")).toMatch(/set_out_at IS (NOT )?NULL/);
    expect(body("declutter_handover_sweep")).toContain("h.set_out_photo_path IS NOT NULL");
  });

  it("DEC-381 a missed free pickup starts the 30-day free pause; the asker is told in free-pickup words", () => {
    const close = body("declutter_close_paid_order");
    const free = close.slice(close.indexOf("IF o.status IS NOT DISTINCT FROM 'paid' AND o.paid_with = 'free' THEN"), close.indexOf("RETURN jsonb_build_object('result', 'cancelled', 'free', true)"));
    expect(free).toContain("IF p_reason = 'buyer_no_show' AND o.buyer_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.declutter_bookings bk WHERE bk.order_id = o.id AND (bk.slot_start IS NOT NULL OR bk.pickup_day IS NOT NULL OR bk.buyer_missed_at IS NOT NULL)) THEN");
    expect(free).toContain("INSERT INTO public.declutter_free_pauses (user_id, free_blocked_until, order_id)");
    expect(free).toContain("GREATEST(public.declutter_free_pauses.free_blocked_until, EXCLUDED.free_blocked_until)");
    expect(free).toContain("'You missed your free pickup'");
    // The strike stays (current rule), and close_reason stays 'refunded' (the CHECK has no 'buyer_no_show').
    expect(free).toContain("PERFORM public.declutter_give_strike(");
    expect(free).toContain("close_reason = 'refunded'");
    expect(free).not.toContain("close_reason = 'buyer_no_show'");
    // The dead trigger and its function are gone.
    expect(DEFS.has("declutter_free_pause_on_no_show")).toBe(false);
    // Q4-54: found by content, not pinned by name (20261209200500 restated declutter_report_no_show from that file).
    // The newest migration that names the trigger ends by dropping it (no CREATE TRIGGER after the drop).
    const migDir = join(process.cwd(), "supabase/migrations");
    const trig = "trg_declutter_orders_free_pause_on_no_show";
    const naming = readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()
      .map((f) => blankSqlComments(readFileSync(join(migDir, f), "utf8"))).filter((sql) => sql.includes(trig));
    expect(naming.length).toBeGreaterThan(1);
    const newest = naming[naming.length - 1];
    expect(newest).toContain(`DROP TRIGGER IF EXISTS ${trig} ON public.declutter_orders;`);
    expect(newest.lastIndexOf(`DROP TRIGGER IF EXISTS ${trig}`)).toBeGreaterThan(newest.lastIndexOf(`CREATE TRIGGER ${trig}`));
    // The first-miss notice to a free asker speaks of the giver and the pause, not a sale.
    const noShow = body("declutter_report_no_show");
    expect(noShow).toContain("IF o.paid_with = 'free' THEN");
    expect(noShow).toContain("The giver says you didn''t come for \"%s\".");
    // Both new notices read in Spanish.
    expect(noticeInSpanish("You missed your free pickup")).toBe("No vino a recoger su artículo gratis");
    expect(noticeInSpanish('The giver says you didn\'t come for "Kids bike". You can pick one new time. Miss again and it goes back up, you get a strike, and you can\'t ask for free items for 30 days.'))
      .toMatch(/^Quien lo regala dice que usted no vino por "Kids bike"\./);
    expect(noticeInSpanish('"Kids bike": you didn\'t come at your pickup time, so it went back up for others. You can ask for free items again on January 2.'))
      .toMatch(/el 2 de enero\.$/);
  });

  it("DEC-158 a buyer with no open pickup time can report it on every pickup kind, and is told so", async () => {
    // The card passes the report form to every buyer, not only porch.
    expect(src("src/components/declutter/DeclutterHandoverViews.tsx")).toContain('noTimes={order.side === "buyer" ? <ProblemForm orderId={order.orderId} side={order.side} stage="waiting" /> : null}');
    // The picker's words: report it below; no dead "Message the seller to agree a time".
    wrap(<PickupSlotPicker orderId="o1" value={null} onPick={() => {}} fallback={null} noTimes={<button type="button">Report a problem</button>} />);
    const line = await screen.findByTestId("declutter-no-pickup-slots");
    expect(line).toHaveTextContent(enDeclBuy["dbuy.time.noneOpen"]);
    expect(line.textContent).not.toMatch(/Message the seller/);
    expect(screen.getByRole("button", { name: "Report a problem" })).toBeInTheDocument();
    expect(esDeclPanels["dbuy.time.noneOpen"]).toBeTruthy();
    // What the line promises is what the server does: an open problem holds the 7-day close and any strike.
    const sweep = body("declutter_handover_sweep");
    const closeUnbooked = sweep.slice(sweep.indexOf("o2.paid_at + interval '7 days' <= now()"), sweep.indexOf("v_no_times := v_no_times + 1"));
    expect(closeUnbooked).toContain("NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')");
    expect(body("declutter_report_problem")).not.toMatch(/not_booked_yet|too_early/);
    // And a buyer who never reports it: with no open time before the deadline, the 7-day close is nobody's fault.
    expect(closeUnbooked).toContain("IF public.declutter_order_had_open_slot(o.id) THEN PERFORM public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up',");
    expect(closeUnbooked).toContain("ELSE PERFORM public.declutter_close_paid_order(o.id, 'admin_no_fault', NULL, NULL, NULL);");
    // The open-time check is the booking check itself, stepped through paid_at .. book_by.
    expect(body("declutter_order_had_open_slot")).toContain("WHERE public.declutter_order_slot_in_windows(o.id, o.seller_id, s.t)");
    // Review follow-up: the seller's live times count only from their last save (a time added on day 6 is not open
    // for days 1 to 5); frozen place hours and seller spot hours are read as they were.
    expect(body("declutter_order_had_open_slot")).toContain("SELECT max(w.created_at) INTO v_live_from FROM public.declutter_pickup_windows w WHERE w.seller_id = o.seller_id;");
    expect(body("declutter_order_had_open_slot")).toContain("AND (v_live_from IS NULL OR s.t >= v_live_from)");
    expect(noticeInSpanish("No pickup time was open")).toBe("No había ninguna hora de recogida abierta");
    expect(noticeInSpanish("None of the seller's pickup times were open before your pickup deadline, so the order is cancelled. You get no strike."))
      .toMatch(/^Ninguna de las horas de recogida del vendedor/);
    expect(noticeInSpanish("None of your pickup times were open before the buyer's pickup deadline, so the order is cancelled. Add more pickup times in your selling settings."))
      .toMatch(/^Ninguna de sus horas de recogida/);
  });

  it("DEC-159 a door-pickup seller is told which place the buyer is coming to", async () => {
    // The card: the place, labelled for the door pickup.
    expect(src("src/components/declutter/DeclutterHandoverViews.tsx")).toContain('{order.handover === "pickup_home" && order.side === "seller" && <OrderPorchPlace orderId={order.orderId} side="seller" door />}');
    fx.place = { label: "Office", area: "Lafayette", address: "412 Jefferson St, Lafayette" };
    wrap(<OrderPorchPlace orderId="o1" side="seller" door />);
    const p = await screen.findByText(/The buyer comes to:/);
    expect(p).toHaveTextContent(`${enPorchPlaces["ppk.doorPlace"]} Office (412 Jefferson St, Lafayette)`);
    expect(esPorchPlaces["ppk.doorPlace"]).toBe("El comprador viene a:");
    // The 1-hour reminder names it too, from the place frozen at checkout.
    const sweep = body("declutter_pickup_reminder_sweep");
    // Land #5144 (placeLabelsSellerOnly): built by one helper that writes the line for the order's seller only.
    expect(sweep).toContain("v_place := public.declutter_door_place_line(r.order_id, r.seller_id);");
    const line = body("declutter_door_place_line");
    expect(line).toContain("FROM public.declutter_order_porch_places pp WHERE pp.order_id = p_order_id;");
    expect(line).toContain("IF v_side IS DISTINCT FROM 'seller' THEN RETURN NULL; END IF;");
    expect(line).toContain("CASE WHEN v_side = 'seller' THEN pp.label END");
    expect(sweep).toContain("'The buyer comes for %s at %s %s, at %s. Have it ready at the door.'");
    expect(noticeInSpanish("The buyer comes for Lamp at 3:00 PM today, at Office (412 Jefferson St). Have it ready at the door."))
      .toBe("El comprador viene por Lamp a las 3:00 PM hoy, a Office (412 Jefferson St). Téngalo listo en la puerta.");
  });

  it("DEC-160 a quiet porch order alerts staff once, 72 hours after its time (owner Q2151 b)", () => {
    const sweep = body("declutter_pickup_reminder_sweep");
    const quiet = sweep.slice(sweep.indexOf("FOR q IN"), sweep.indexOf("RETURN v_sent;"));
    for (const rule of [
      "o.status = 'paid' AND o.handover = 'porch'",
      "public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '72 hours' <= now()",
      "h.set_out_at IS NULL AND h.picked_up_at IS NULL AND h.confirmed_at IS NULL",
      "h.no_show_reported_at IS NULL AND h.porch_quiet_alerted_at IS NULL",
      "NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')",
      "o.is_seed IS NOT TRUE",
      "NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)",
      "UPDATE public.declutter_handovers SET porch_quiet_alerted_at = now() WHERE order_id = q.id AND porch_quiet_alerted_at IS NULL",
      "ur.role = 'admin'",
      "'Porch pickup with no photo'",
    ]) expect(quiet).toContain(rule);
    // The claim comes before the alert, so a retry never alerts twice.
    expect(quiet.indexOf("SET porch_quiet_alerted_at = now()")).toBeLessThan(quiet.indexOf("'Porch pickup with no photo'"));
    expect(noticeInSpanish("Porch pickup with no photo")).toBe("Recogida en el porche sin foto");
  });
  it("DEC-160 review: the staff alert names the order and opens it in Admin > Declutter, Waiting orders", async () => {
    const sweep = body("declutter_pickup_reminder_sweep");
    const quiet = sweep.slice(sweep.indexOf("FOR q IN"), sweep.indexOf("RETURN v_sent;"));
    const perAdmin = quiet.slice(quiet.indexOf("FOR a IN SELECT DISTINCT ur.user_id"), quiet.indexOf("END LOOP;", quiet.indexOf("FOR a IN SELECT DISTINCT ur.user_id")));
    // Inside the admin loop: every admin's bell row carries the order (declutter_notify clears the ref after one notice).
    expect(perAdmin).toContain("PERFORM public.declutter_notice_ref(q.id);");
    expect(perAdmin).toContain("The porch pickup of %s (order %s) is 72 hours past its time");
    expect(perAdmin).toContain("'/admin?view=declutter&order=' || q.id::text");
    expect(quiet).toContain("v_what := public.declutter_order_items_named(q.id);");
    expect(quiet).toContain("v_what, left(q.id::text, 8)");
    // The list it opens: admin only, paid pickups past their time with no tap and no open problem, test data on request.
    const list = body("declutter_admin_waiting_orders");
    for (const rule of [
      "IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN RAISE EXCEPTION 'not_admin'",
      "o.status = 'paid' AND o.handover IN ('porch', 'pickup_home', 'meetup')",
      "public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '24 hours' <= now()",
      "h.set_out_at IS NULL AND h.picked_up_at IS NULL AND h.confirmed_at IS NULL AND h.seller_confirmed_at IS NULL AND h.no_show_reported_at IS NULL",
      "NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')",
      "OR (o.is_seed IS NOT TRUE AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id))",
    ]) expect(list).toContain(rule);
    expect(src("src/components/admin/AdminDeclutter.tsx")).toContain("<DeclutterWaitingOrdersCard includeTest={showTest} />");
    expect(noticeInSpanish('The porch pickup of "Crib" (order 1a2b3c4d) is 72 hours past its time with no porch photo and no "I got it". The money is held. See Waiting orders in Admin, Declutter.'))
      .toBe('La recogida en el porche de "Crib" (pedido 1a2b3c4d) lleva 72 horas pasada su hora sin foto del porche y sin "Lo recibí". El dinero sigue retenido. Véala en Pedidos en espera, en Admin, Declutter.');
    // The screen: the order the alert links to is marked, with its item, both people and the alert time.
    const oid = "1a2b3c4d-0000-4000-8000-000000000001";
    fx.waiting = [
      { order_id: "99999999-0000-4000-8000-000000000002", handover: "pickup_home", items: '"Desk"', buyer_name: "Ann", seller_name: "Sam",
        booked_for: longAgo, paid_at: longAgo, total_cents: 4000, held_nudged_at: null, porch_quiet_alerted_at: null },
      { order_id: oid, handover: "porch", items: '"Crib"', buyer_name: "Ann", seller_name: null,
        booked_for: longAgo, paid_at: longAgo, total_cents: 2500, held_nudged_at: longAgo, porch_quiet_alerted_at: longAgo },
    ];
    window.history.replaceState(null, "", `/admin?view=declutter&order=${oid}`);
    const { container } = wrap(<DeclutterWaitingOrdersCard />);
    expect(await screen.findByText('"Crib"')).toBeInTheDocument();
    const linked = container.querySelector(`[data-waiting-order="${oid}"]`);
    expect(linked?.getAttribute("aria-current")).toBe("true");
    expect(linked).toHaveTextContent("Porch pickup. Order 1a2b3c4d.");
    expect(linked).toHaveTextContent(/Paid \$25\. The money is held\./);
    expect(linked).toHaveTextContent(/Staff alerted .*: no porch photo after 72 hours\./);
    expect(container.querySelector('[data-waiting-order="99999999-0000-4000-8000-000000000002"]')?.getAttribute("aria-current")).toBeNull();
    cleanup();
    fx.waiting = null;
    const hidden = wrap(<DeclutterWaitingOrdersCard />);
    // Before the read is on the server (null), the card goes away once the read answers.
    await waitFor(() => expect(hidden.container.textContent).not.toMatch(/Waiting orders/));
  });

  it("DEC-155 review: the admin's problem case still shows the porch photo from the missed pickup", async () => {
    // The admin read returns the archived photo, and an admin may read any handover path.
    expect(body("declutter_admin_open_problems")).toContain("h.missed_set_out_photo_path");
    expect(body("declutter_handover_photo_access")).toContain("RETURN public.has_role(v_uid, 'admin')");
    const d = {
      handover: "porch", order_status: "paid", items_cents: 2500, bundle_discount_cents: 0, delivery_cents: 0, premium_cents: 0, tax_cents: 0,
      total_cents: 2500, paid_at: longAgo, item_titles: ["Crib"], item_photo_paths: [], buyer_name: "Ann", seller_name: "Sam",
      set_out_photo_path: null, set_out_at: null, picked_up_photo_path: null, picked_up_at: null, picked_up_distance_m: null,
      confirmed_at: null, confirmed_by: null, helpr_delivery: false, missed_set_out_photo_path: "s1/declutter/handover/o1/out-1.jpg",
    } satisfies AdminProblemDetail;
    wrap(<ProblemCaseView problemId="p1" d={d} />);
    expect(await screen.findByAltText("Porch photo (missed pickup)")).toHaveAttribute("src", "https://signed.test/s1/declutter/handover/o1/out-1.jpg");
    expect(screen.getByText("Porch photo (missed pickup)")).toBeInTheDocument();
    cleanup();
    wrap(<ProblemCaseView problemId="p1" d={{ ...d, missed_set_out_photo_path: null }} />);
    expect(await screen.findAllByText("No photo.")).toHaveLength(2);
    // Nit: the new storage-path column is checked after a restore (DR-004) and typed.
    expect(STORAGE_REFERENCE_COLUMNS.some((c: { table: string; column: string; bucket: string | null }) =>
      c.table === "declutter_handovers" && c.column === "missed_set_out_photo_path" && c.bucket === "declutter-handover")).toBe(true);
    expect(src("src/integrations/supabase/types.ts")).toContain("missed_set_out_photo_path: string | null porch_quiet_alerted_at: string | null");
  });

  it("DEC-158 / FTU-1144 review: the seller is told the buyer can't book, with a way to add a pickup time", async () => {
    const future = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const seller = (handover: PaidOrder["handover"]) => (
      <MemoryRouter><BookingPanel order={order({ handover })} booking={null} /></MemoryRouter>
    );
    for (const kind of ["pickup_home", "meetup", "porch"] as const) {
      fx.windows = { windows: [], latestPickupAt: future };
      wrap(seller(kind));
      const line = await screen.findByTestId("declutter-seller-no-open-times");
      expect(line.textContent).toMatch(/^The buyer can't book: none of your pickup times are open before .+\./);
      expect(screen.getByRole("link", { name: enDeclBuy["dbk.addPickupTime"] })).toHaveAttribute("href", "/declutter/settings");
      cleanup();
    }
    // A time that is open: nothing to say (the card's own "Waiting on the buyer" line covers it).
    fx.windows = { windows: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "00:00", ends: "23:59" })), latestPickupAt: future };
    wrap(seller("pickup_home"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("declutter-seller-no-open-times")).toBeNull();
    cleanup();
    // The buyer never sees the seller's line.
    fx.windows = { windows: [], latestPickupAt: future };
    wrap(<MemoryRouter><BookingPanel order={order({ side: "buyer", handover: "pickup_home" })} booking={null} /></MemoryRouter>);
    expect(await screen.findByTestId("declutter-no-pickup-slots")).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-seller-no-open-times")).toBeNull();
    expect(esDeclPanels["dbk.sellerNoTimes"]).toContain("{by}");
    expect(esDeclPanels["dbk.addPickupTime"]).toBeTruthy();
  });

  it("DEC-159 review: the seller's \"Pickup booked\" notice names the door place", () => {
    const fn = body("declutter_book_pickup");
    expect(fn).toContain("IF v_side = 'buyer' AND o.handover = 'pickup_home' THEN");
    expect(fn).toContain("v_place := public.declutter_door_place_line(o.id, o.seller_id);");
    expect(fn).toContain("CASE WHEN v_place IS NULL THEN '' ELSE ', at ' || v_place END");
    expect(noticeInSpanish("Lamp: Pickup is Thu Dec 3 at 3:00 PM, at Office (412 Jefferson St)."))
      .toBe("Lamp: la recogida es el jue 3 dic a las 3:00 PM, en Office (412 Jefferson St).");
    expect(noticeInSpanish("Pickup is Thu Dec 3 at 3:00 PM, at 9 Pine St.")).toBe("La recogida es el jue 3 dic a las 3:00 PM, en 9 Pine St.");
  });
});
