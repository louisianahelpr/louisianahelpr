/**
 * Fix queue 1203, packet Q4-46 (Declutter: problems, refunds and returns). One test per finding, named by its id.
 * The SQL behaviour runs verbatim in PGlite:
 *   DEC-233 DEC-234 DEC-243 DEC-246 DEC-256  src/test/pglite/fixQueueQ446Reads.pglite.mjs      ALL PASS; 14 FAILED with NEW_MIGRATION=skip
 *   DEC-242 DEC-461                          src/test/pglite/fixQueueQ446Reminders.pglite.mjs  ALL PASS; 13 FAILED with NEW_MIGRATION=skip
 *   DEC-242 (texts)                          src/test/pglite/fixQueueQ446Sms.pglite.mjs        ALL PASS; 9 FAILED with NEW_MIGRATION=skip
 * DEC-255 was already fixed on the train (FTU-0820: decide_by on every problem, 20261203201500, and the note's
 * decideBy line); it is not repeated here.
 *
 * @mutate src/components/declutter/DeclutterRefundReturn.tsx | if (f) setShot(f); | if (f) drop.mutate(f);
 * @mutate src/components/declutter/DeclutterRefundReturn.tsx |     const early = !!r.return_day && r.return_day > louisianaToday(); |     const early = false;
 * @mutate src/components/declutter/useSellerReportsToAnswer.ts |     return !!r.return_address && Number.isFinite(at) && at <= now + 12 * 3_600_000; |     return false;
 * @mutate src/lib/declutter/declutterTodos.ts |     const returning = r.status === "returning"; |     const returning = false;
 * @mutate supabase/migrations/20261209171446_q4_46_declutter_refund_reads_and_notices.sql |        AND (o.stripe_payment_intent_id IS NOT NULL OR o.status <> 'expired') |        AND o.stripe_payment_intent_id IS NOT NULL
 * @mutate supabase/migrations/20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql |                  greatest(0, o2.items_cents - least(COALESCE(p.refunded_cents, 0), o2.items_cents)) AS earned, |                  o2.items_cents - o2.bundle_discount_cents AS earned,
 * @mutate supabase/migrations/20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql |     CASE WHEN v_side = 'buyer' THEN 'A problem was reported on your sale' ELSE 'A problem was reported on your purchase' END, |     'A problem was reported on your sale',
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |       PERFORM public.declutter_notice_ref(CASE WHEN r.step = 'no_show_answer' THEN r.order_id ELSE r.ref_id END); |       NULL;
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Return closes soon", "La devolución cierra pronto"], |   ["Return closes later", "La devolución cierra pronto"],
 * @mutate supabase/functions/_shared/noticeEs.ts | 'El comprador dice que usted no se presentó para "{q}". Siguiente: responda mañana | 'El comprador dice que usted no se presentó para "{q}". Siguiente: responda hoy
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["A problem was reported on your purchase", "Se reportó un problema con su compra"], |   ["A problem was reported on your order", "Se reportó un problema con su compra"],
 * @mutate supabase/migrations/20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql |   AFTER INSERT ON public.declutter_problems |   AFTER UPDATE OF note ON public.declutter_problems
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclTodos } from "@/lib/i18n/enDeclTodos";
import { esDeclTodos } from "@/lib/i18n/esDeclTodos";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import type { MyRefundTodo, RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({ dropped: [] as unknown[][], uploaded: [] as string[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "4a460000-0000-4000-8000-000000000002" }, isReady: true }) }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.45, lng: -91.15 }) }));
vi.mock("@/lib/declutter/refundReturns", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/refundReturns")>();
  return {
    ...real,
    uploadReturnPhoto: async (_u: string, _o: string, f: File) => { state.uploaded.push(f.name); return `me/declutter/return/o1/${f.name}`; },
    returnDroppedOff: async (...a: unknown[]) => { state.dropped.push(a); return { result: "dropped_off" }; },
  };
});

import { DeclutterReturnBuyer, louisianaToday } from "@/components/declutter/DeclutterRefundReturn";
import { refundAwaitsSeller } from "@/components/declutter/useSellerReportsToAnswer";
import { declutterTodos } from "@/lib/declutter/declutterTodos";

const defs = effectiveDefs("supabase/migrations");
const def = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");

const dayFrom = (offsetDays: number) => {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
  return fmt.format(new Date(Date.now() + offsetDays * 86_400_000));
};
function view(over: Record<string, unknown> = {}): RefundRequestView {
  return {
    order_id: "o1", side: "buyer", handed_over: true, window_ends_at: null, can_ask: false, can_report: false, items_cents: 4000,
    full_refund_cents: 4000, delivery_kept_cents: 0,
    request: {
      id: "r1", status: "returning", reason: "damaged", note: "Leg cracked", answer_by: "2026-12-08T18:00:00Z", offer_cents: null,
      offer_answer_by: null, declined_at: null, return_by: null, returned_at: null, report_until: null, refund_cents: null,
      refund_status: null, created_at: "2026-12-06T18:00:00Z", return_way: "drop_off", return_day: dayFrom(0),
      return_dropped_off_at: null, drop_off_address: "12 Elm St", ...over,
    },
  } as RefundRequestView;
}
function show(v: RefundRequestView) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterReturnBuyer v={v} who="Ann" /></QueryClientProvider>);
}
const pick = (name: string) => {
  const input = document.getElementById("dcl-return-o1") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], name, { type: "image/jpeg" })] } });
};

beforeEach(() => { state.dropped.length = 0; state.uploaded.length = 0; });
afterEach(cleanup);

describe("Q4-46 returns: the drop-off photo", () => {
  it("FTU-0818 FTU-1166: the drop-off photo opens a preview sheet with Retake; nothing is sent until Send", async () => {
    globalThis.URL.createObjectURL ??= () => "blob:unit";
    globalThis.URL.revokeObjectURL ??= () => {};
    show(view());
    pick("blurry.jpg");
    expect(await screen.findByText("Dropped it off?")).toBeTruthy();
    expect(screen.getByText("This photo tells Ann it's back. Your refund is sent once Ann confirms.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retake" })).toBeTruthy();
    expect(state.dropped).toHaveLength(0);
    expect(state.uploaded).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Send photo · it's back" }));
    await waitFor(() => expect(state.dropped).toHaveLength(1));
    expect(state.uploaded).toEqual(["blurry.jpg"]);
    expect(state.dropped[0]).toEqual(["r1", "me/declutter/return/o1/blurry.jpg", { lat: 30.45, lng: -91.15 }]);
  });

  it("DEC-253: before the seller's day the photo button waits and says from when; on the day it says the location is checked", () => {
    const later = dayFrom(3);
    expect(louisianaToday() < later).toBe(true);
    const early = show(view({ return_day: later }));
    const btn = screen.getByRole("button", { name: "Take your drop-off photo" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(document.querySelector("[data-return-drop-from]")?.textContent).toMatch(/^You can drop it off from .+\.$/);
    // FTUD-268: the buyer is told how to ask for another day (the order chat stays open while the return is open).
    expect(document.querySelector("[data-return-drop-from]")?.textContent).toContain("Can't make that day? Ask Ann for another one in your order chat.");
    expect(document.querySelector("[data-return-drop-where]")).toBeNull();
    early.unmount();
    show(view({ return_day: dayFrom(0) }));
    expect((screen.getByRole("button", { name: "Take your drop-off photo" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("Take the photo at Ann's address. We check your location once, only to show the item got there, so allow it when asked.")).toBeTruthy();
    expect(document.querySelector("[data-return-drop-from]")).toBeNull();
  });

  it("FTU-0818 FTU-1166 DEC-253 DEC-243: every new word is in English and Spanish, with no em dash", () => {
    const keys = ["drt.dropQ", "drt.dropTells", "drt.dropAlt", "drt.dropRetake", "drt.dropSend", "drt.dropFrom", "drt.dropWhere"] as const;
    for (const k of keys) {
      expect(enDeclRefund[k]).toBeTruthy();
      expect(esDeclRefund[k]).toBeTruthy();
      expect(`${enDeclRefund[k]} ${esDeclRefund[k]}`).not.toMatch(/—/);
    }
    for (const k of ["dt.returnSeller", "dt.returnBuyer", "dt.openReturn"] as const) {
      expect(enDeclTodos[k]).toBeTruthy();
      expect(esDeclTodos[k]).toBeTruthy();
    }
  });
});

describe("Q4-46 to-dos", () => {
  it("DEC-243: returns waiting on the member are Home to-dos, and Selling's To answer reads the same collect rule", () => {
    const now = Date.parse("2026-12-08T15:00:00Z");
    const due = "2026-12-09T15:00:00Z";
    const rows: MyRefundTodo[] = [
      { request_id: "r1", order_id: "o1", my_side: "seller", status: "returning", due_at: due, title: "Lamp", item_count: 1 },
      { request_id: "r2", order_id: "o2", my_side: "buyer", status: "returning", due_at: due, title: "Chair", item_count: 1 },
    ];
    const out = declutterTodos([], [], now, rows).map((x) => x.item);
    expect(out.map((i) => [i.title, i.action, i.to])).toEqual([
      // Q4-98 DEC-466: each opens its order.
      ["Get the item back and confirm it", "Open return", "/declutter?tab=selling&order=o1"],
      ["Finish your part of the return", "Open return", "/declutter?tab=buying&order=o2"],
    ]);
    const req = (over: Record<string, unknown>) => ({ request: { ...view().request!, ...over } }) as Pick<RefundRequestView, "request">;
    const soon = new Date(now + 6 * 3_600_000).toISOString();
    const far = new Date(now + 40 * 3_600_000).toISOString();
    expect(refundAwaitsSeller(req({ return_way: "collect", return_address: "12 Elm St", return_at: soon }), now)).toBe(true);
    expect(refundAwaitsSeller(req({ return_way: "collect", return_address: "12 Elm St", return_at: far }), now)).toBe(false);
    expect(refundAwaitsSeller(req({ return_way: "collect", return_address: null, return_at: soon }), now)).toBe(false);
    expect(refundAwaitsSeller(req({ return_way: "drop_off", return_dropped_off_at: "2026-12-08T14:00:00Z" }), now)).toBe(true);
    expect(refundAwaitsSeller(req({ return_way: "drop_off", return_dropped_off_at: null }), now)).toBe(false);
    // The server's rule is the same one (declutter_my_refund_todos, PGlite-proved in fixQueueQ446Reads).
    const f = def("declutter_my_refund_todos");
    expect(defs.get("declutter_my_refund_todos")?.file).toBe("20261209171446_q4_46_declutter_refund_reads_and_notices.sql");
    expect(f).toContain("WHEN r.status = 'returning' THEN public.declutter_return_backstop_at(r)");
    expect(f).toContain("OR (r.return_way = 'collect' AND r.return_address IS NOT NULL AND r.return_at <= now() + interval '12 hours')");
    expect(f).toContain("OR (r.return_way = 'collect' AND r.return_address IS NULL)");
  });
});

// Q455 was 20261209205500_q4_55_declutter_admin_problem_and_review_reads.sql; Q5-16 (20261211210100) restated it since.

describe("Q4-46 SQL: the newest definitions", () => {
  const FIX = "20261209171446_q4_46_declutter_refund_reads_and_notices.sql";
  const REM = "20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql";

  it("DEC-233: refunded totals read a gift-only order's refund (no payment intent)", () => {
    expect(defs.get("declutter_my_refunded_cents")?.file).toBe(FIX);
    const f = def("declutter_my_refunded_cents");
    expect(f).toContain("AND r.stripe_payment_intent_id IS NOT DISTINCT FROM o.stripe_payment_intent_id");
    expect(f).toContain("AND (o.stripe_payment_intent_id IS NOT NULL OR o.status <> 'expired')");
    expect(f).not.toMatch(/AND o\.stripe_payment_intent_id IS NOT NULL\s+UNION ALL/);
  });

  it("DEC-234: the full refund shown is computed as the refund sent (prorated fee, capped at the card part, setup share)", () => {
    expect(defs.get("declutter_full_refund_cents")?.file).toBe("20261222200400_v622_not_as_described_full_refund.sql"); // V-622 (owner 2026-12-22) restated it with one new arm
    const f = def("declutter_full_refund_cents");
    expect(f).toContain("public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, public.declutter_delivery_reserved_cents(o.id))");
    expect(f).toContain("public.declutter_order_gift_net_cents(o.id)");
    expect(f).toContain("x.setup_state IN ('claimed', 'refund_due', 'refunded')");
  });

  it("DEC-246: selling home earns items_cents less what was refunded, and drops sales refunded in full", () => {
    expect(defs.get("declutter_selling_home")?.file).toBe("20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql"); // FTUD-15 restated it; FIX's body merged with DEC-354's (20261209190000), restated by Q4-80 DEC-350
    const f = def("declutter_selling_home");
    expect(f).not.toContain("o.items_cents - o.bundle_discount_cents");
    expect(f).toContain("LEFT JOIN public.declutter_payouts p ON p.order_id = o2.id");
    expect(f).toContain("AND NOT o.refunded_whole");
  });

  it("DEC-256: the problem notice names the recipient's side and asks them to add theirs", () => {
    expect(defs.get("declutter_report_problem")?.file).toBe("20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql"); // Q5-16 restated it after Q4-55; // Q4-55 restated it (the admin notice for a safety report); the member notices are this packet's
    const f = def("declutter_report_problem");
    expect(f).toContain("'A problem was reported on your purchase'");
    // DBU-15 (20261228061409): the money sentence only when money is held.
    expect(f).toContain("Add your side, with photos, from your order so we can read both. %s");
    expect(f).toContain("CASE WHEN o.paid_with = 'free' THEN 'We usually decide within 2 days.' ELSE 'The money stays held until we decide, usually within 2 days.' END");
    expect(f).not.toContain("We may ask you for photos.");
  });

  it("DEC-242: the sweep reminds the no-show answer and the return before their deadlines", () => {
    // SHO-492 (20261217023052) restated it: the shop_order reminder carries its order as its ref too.
    expect(defs.get("sweep_needs_you_reminders")?.file).toBe("20261221210904_shops_notices_name_and_open_the_order.sql");
    const f = def("sweep_needs_you_reminders");
    expect(f).toContain("SELECT 'no_show_answer', d.id, h.no_show_answer_by, d.seller_id, d.buyer_id,");
    expect(f).toContain("SELECT 'refund_return', q.id, public.declutter_return_backstop_at(q),");
    expect(f).toContain("AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = d.id AND p.status = 'open')");
    const sql = readFileSync(`supabase/migrations/${REM}`, "utf8");
    expect(sql).toContain("CHECK (step IN ('offer', 'refund_answer', 'refund_offer', 'shop_order', 'no_show_answer', 'refund_return'))");
  });

  it("DEC-461: offer and refund reminders carry their ref and own order, and a refund request retires its notices", () => {
    const f = def("sweep_needs_you_reminders");
    // SHO-492: every step sets its ref now, the shop's order reminder included.
    expect(f).toMatch(/PERFORM public\.declutter_notice_about\(r\.order_id\);\s+PERFORM public\.declutter_notice_ref\(/);
    expect(f).toContain("PERFORM public.declutter_notice_about(NULL);");
    const sql = blankSqlComments(readFileSync(`supabase/migrations/${REM}`, "utf8"));
    expect(sql).toMatch(/CREATE TRIGGER trg_declutter_refund_requests_retire_notices\s+AFTER UPDATE OF status, return_dropped_off_at, return_address ON public\.declutter_refund_requests/);
    expect(sql).toContain("EXECUTE FUNCTION public.declutter_retire_ref_notices();");
  });
});

describe("Q4-46 server notices in Spanish", () => {
  const REM = "20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql";
  // The member notice's words are Q4-46's; Q4-55 (Q455) restated the function for the admin's safety notice only.
  const tail = "Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.";
  const tailEs = "Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.";

  it("DEC-242: every new reminder title and body (today and tomorrow) reads in Spanish", () => {
    const sweep = def("sweep_needs_you_reminders");
    const cases: Array<[string, string]> = [
      ["Bring the item back", "Devuelva el artículo"],
      ["Send your return address", "Envíe la dirección para la devolución"],
      ["Pick up the return", "Recoja la devolución"],
      ["Confirm the return", "Confirme la devolución"],
      ["Return closes soon", "La devolución cierra pronto"],
      ["Answer the no-show report", "Responda el reporte de ausencia"],
      ["No-show answer due soon", "Pronto vence su respuesta al reporte de ausencia"],
    ];
    for (const [en] of cases) expect(sweep, en).toContain(`'${en}'`);
    // Each body as the sweep's format() writes it: the SQL template, the item and v_by ("{time} today|tomorrow").
    const bodies: Array<[string, string]> = [
      ["Your refund on \"%s\" waits on the item going back. Next: drop it off at the seller''s address and take the photo there by %s, or our team decides.",
       'Su reembolso por "Oak chair" espera a que devuelva el artículo. Siguiente: déjelo en la dirección del vendedor y tome la foto ahí {when} antes de las 9:30 PM, o nuestro equipo decide.'],
      ['The seller is coming to get "%s". Next: send the address they pick it up from by %s, or our team decides.',
       'El vendedor va a ir a buscar "Oak chair". Siguiente: envíe la dirección donde lo recoge {when} antes de las 9:30 PM, o nuestro equipo decide.'],
      ["You said you''d pick up \"%s\" from the buyer. Next: get it and tap I got it back by %s, or our team decides.",
       'Usted dijo que iba a recoger "Oak chair" donde el comprador. Siguiente: recójalo y toque Ya lo tengo de vuelta {when} antes de las 9:30 PM, o nuestro equipo decide.'],
      ['The buyer dropped off "%s" at your address. Next: tap I got it back by %s, or our team decides.',
       'El comprador dejó "Oak chair" en su dirección. Siguiente: toque Ya lo tengo de vuelta {when} antes de las 9:30 PM, o nuestro equipo decide.'],
      ["The buyer says \"%s\" wasn''t delivered. Next: answer by %s, or the buyer gets everything back and it counts against you.",
       'El comprador dice que "Oak chair" no se entregó. Siguiente: responda {when} antes de las 9:30 PM, o al comprador se le devuelve todo y cuenta en su contra.'],
      ["The buyer says you didn''t show for \"%s\". Next: answer by %s, or the buyer gets everything back and it counts against you.",
       'El comprador dice que usted no se presentó para "Oak chair". Siguiente: responda {when} antes de las 9:30 PM, o al comprador se le devuelve todo y cuenta en su contra.'],
    ];
    expect(bodies.length).toBeGreaterThan(5);
    for (const [en, es] of bodies) {
      expect(sweep, en).toContain(`'${en}'`);
      for (const [day, dayEs] of [["today", "hoy"], ["tomorrow", "mañana"]] as const) {
        const filled = en.replace(/''/g, "'").replace("%s", "Oak chair").replace("%s", `9:30 PM ${day}`);
        expect(noticeInSpanish(filled), filled).toBe(es.replace("{when}", dayEs));
      }
    }
    for (const [en, es] of cases) expect(noticeInSpanish(en)).toBe(es);
  });

  it("DEC-256: the problem notice's titles and both sides' bodies read in Spanish, for every item wording", () => {
    const f = def("declutter_report_problem");
    expect(defs.get("declutter_report_problem")?.file).toBe("20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql"); // Q5-16 restated it after Q4-55; // Q4-55 restated it (the admin notice for a safety report); the member notices are this packet's
    // DBU-15: the ending is chosen by how the order was paid, so a free item or a trade never hears about held money.
    expect(f).toContain("'The %s reported a problem with %s. Add your side, with photos, from your order so we can read both. %s'");
    expect(f).toContain("CASE WHEN o.paid_with = 'free' THEN 'We usually decide within 2 days.' ELSE 'The money stays held until we decide, usually within 2 days.' END");
    expect(noticeInSpanish("A problem was reported on your sale")).toBe("Se reportó un problema con su venta");
    expect(noticeInSpanish("A problem was reported on your purchase")).toBe("Se reportó un problema con su compra");
    const items: Array<[string, string]> = [
      ['"Oak chair"', '"Oak chair"'],
      ['"Oak chair" and "Lamp"', '"Oak chair" y "Lamp"'],
      ['"Oak chair" and 3 more items', '"Oak chair" y 3 artículos más'],
      ["your item", "su artículo"],
    ];
    for (const [side, sideEs] of [["buyer", "El comprador"], ["seller", "El vendedor"]] as const) {
      for (const [it_, itEs] of items) {
        expect(noticeInSpanish(`The ${side} reported a problem with ${it_}. ${tail}`)).toBe(`${sideEs} reportó un problema con ${itEs}. ${tailEs}`);
        expect(noticeInSpanish(`The ${side} reported a problem with ${it_}. ${tail.replace("The money stays held until we decide, usually", "We usually decide")}`))
          .toBe(`${sideEs} reportó un problema con ${itEs}. ${tailEs.replace("El dinero sigue retenido hasta que decidamos, por lo general en 2 días.", "Por lo general decidimos en 2 días.")}`);
      }
    }
  });

  it("DEC-242 review: opening a problem on the order retires its no-show answer reminders", () => {
    const sql = blankSqlComments(readFileSync(`supabase/migrations/${REM}`, "utf8"));
    expect(sql).toMatch(/CREATE TRIGGER trg_declutter_problems_retire_no_show_reminders\s+AFTER INSERT ON public\.declutter_problems/);
    const fn = def("declutter_problem_retires_no_show_reminders");
    expect(fn).toContain("WHERE declutter_ref = NEW.order_id");
    expect(fn).toContain("AND title IN ('Answer the no-show report', 'No-show answer due soon')");
  });
});
