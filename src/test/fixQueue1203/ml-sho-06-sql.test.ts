/**
 * Shops deep audit 12-03, Medium/Low lane 06: the notice SQL, read as the migrations leave it (newest definitions).
 * The SQL also runs on a real database (each applied 3x, NEW_MIGRATION=skip RED, measured 12-15):
 *   SHO-235 src/test/pglite/sho235ShopOrderEndEmails.pglite.mjs
 *   SHO-264 src/test/pglite/sho264HandoverNudgeWords.pglite.mjs
 *   SHO-244 src/test/pglite/sho244OrderNoticeWords.pglite.mjs
 *
 * @mutate supabase/migrations/20261217024500_shops_order_emails_receipts_by_title.sql |      OR (NEW.title IN ('Order declined', 'Order not answered', 'Order could not go through')\n         AND NEW.link LIKE '/shops/orders%') |      OR (false)
 * @mutate supabase/migrations/20261217024500_shops_order_emails_receipts_by_title.sql |      OR (NEW.title IN ('Order dropped', 'Order withdrawn', 'Order cancelled', 'Order cancelled late', 'No-show recorded',\n                       'Order refunded', 'Preorder cancelled')\n         AND NEW.link LIKE '/shops/dashboard%') |      OR (false)
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |        AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL) -- (b) SHO-264 |        AND true
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |             THEN 'If the work is done, tap "Mark complete" on the order. | THEN 'If they have it, tap "Handed over" on the order.
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |     format('%s ordered %s for %s ($%s for you). | format('%s wants %s for %s ($%s for you).
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |             ELSE ' Open Shops > Orders to see where to pick it up.' END, |             ELSE '' END,
 * @mutate supabase/functions/_shared/noticeEs.ts | 'Pedido nuevo: {n} × "{q}" para el {day}, | 'New order: {n} × "{q}" para el {day},
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { newestTriggerText } from "@/test/helpers/migrationTriggers";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const MIG = resolve(process.cwd(), "supabase/migrations");
const defs = effectiveDefs(MIG);
const body = (name: string) => {
  const d = defs.get(name);
  if (!d) throw new Error(`no live definition of ${name}`);
  return blankSqlComments(d.stmt);
};

describe("SHO-235: an order that ended without a charge is emailed", () => {
  it("the email trigger lists the buyer's and the shop's endings, each on its own side's link", () => {
    const trg = newestTriggerText(MIG, "trg_email_shop_order_notice");
    expect(trg.length).toBeGreaterThan(200);
    expect(trg).toContain("NEW.title IN ('Order declined', 'Order not answered', 'Order could not go through')\n         AND NEW.link LIKE '/shops/orders%'");
    // SHO-306 (fix/audit-ml-1216-sho-04) added the late cancel, the no-show, the refund and the preorder cancel.
    expect(trg).toContain("NEW.title IN ('Order dropped', 'Order withdrawn', 'Order cancelled', 'Order cancelled late', 'No-show recorded',\n                       'Order refunded', 'Preorder cancelled')\n         AND NEW.link LIKE '/shops/dashboard%'");
    // Unchanged: it still goes through the member's Orders email switch.
    expect(trg).toContain("EXECUTE FUNCTION public.email_shop_order_notice()");
  });
});

describe("SHO-264: the held nudge names the button each side has", () => {
  it("a Helpr delivery is left to the Helpr sweep; a service and a shop delivery have their own words", () => {
    const sweep = body("shop_handover_sweep");
    const b = sweep.slice(sweep.indexOf("(o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS held_from"));
    expect(b.length).toBeGreaterThan(500);
    expect(b).toContain("AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)");
    expect(b).toContain(`THEN 'If the work is done, tap "Mark complete" on the order.`);
    expect(b).toContain(`THEN 'If the work is done, tap "It''s done" on the order in Shops.`);
    expect(b).toContain(`THEN 'If it''s delivered, tap "Handed over" on the order.`);
  });
});

describe("SHO-244 / SHO-222: New order and Order accepted say what and what next", () => {
  it("the shop's New order names the item, its amount and the answer-by time; Order accepted says where to look", () => {
    const held = body("shop_mark_order_held");
    expect(held).toContain(`format('%s ordered %s for %s ($%s for you). Accept or decline by %s %s, or it''s cancelled and the buyer isn''t charged.'`);
    expect(held).toContain("to_char(v_accept_by AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')");
    expect(held).not.toContain("is waiting. Accept or decline it within 24 hours, or it drops.");
    const cap = body("shop_order_captured");
    for (const next of [" Open Shops > Orders to see where to pick it up.", " The shop brings it to you. Open Shops > Orders for the details.", " A Helpr brings it to you. Open Shops > Orders to follow it."]) {
      expect(cap).toContain(next);
    }
  });

  it("both read in Spanish", () => {
    expect(noticeInSpanish(`New order: 2 × "Pecan pralines" for December 5, $24.00 for you. Accept or decline by Fri 3:12 PM, or it's cancelled and the buyer isn't charged.`))
      .toBe(`Pedido nuevo: 2 × "Pecan pralines" para el 5 de diciembre, $24.00 para usted. Acéptelo o rechácelo antes del vie a las 3:12 PM, o se cancela y no se le cobra al comprador.`);
    expect(noticeInSpanish(`New order: 1 × "Candle" and more for December 5, $29.00 for you. Accept or decline by Thu 11:59 PM, or it's cancelled and the buyer isn't charged.`))
      .toMatch(/^Pedido nuevo: 1 × "Candle" y más para el 5 de diciembre/);
    expect(noticeInSpanish("The shop accepted your order for December 5 and your card was charged $25.20. Open Shops > Orders to see where to pick it up."))
      .toBe("La tienda aceptó su pedido para el 5 de diciembre y se cobró $25.20 a su tarjeta. Abra Tiendas > Pedidos para ver dónde recogerlo.");
  });
});
