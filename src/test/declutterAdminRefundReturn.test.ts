/**
 * DEC-238 (owner Q16 pick A, 2026-12-15): an admin refund after the handover never tells a buyer to give back an item
 * they never got, and an item the buyer still has comes back through the return steps. Reads the definitions the
 * migrations leave (effectiveDefs, comments blanked). Behaviour: src/test/pglite/declutterAdminRefundReturn.pglite.mjs.
 *
 * @mutate supabase/migrations/20261215195408_declutter_admin_refund_uses_return_steps.sql |       v_return := p.reason IN ('not_as_described', 'damaged') |       v_return := false AND p.reason IN ('not_as_described', 'damaged')
 * @mutate supabase/migrations/20261215195408_declutter_admin_refund_uses_return_steps.sql |         AND v_rq.reason IS DISTINCT FROM 'not_received' |         AND true
 * @mutate supabase/migrations/20261215195408_declutter_admin_refund_uses_return_steps.sql |   v_out := public.declutter_refund_after_handover(o.id, COALESCE(r.admin_refund_reason, 'refund_request_full'), NULL); |   v_out := public.declutter_refund_after_handover(o.id, 'refund_request_full', NULL);
 * @mutate supabase/migrations/20261215195408_declutter_admin_refund_uses_return_steps.sql |       IF r.status = 'returning' AND r.admin_refund_reason IS NOT NULL AND public.declutter_return_backstop_at(r) <= now() THEN |       IF false THEN
 * @mutate supabase/migrations/20261215195408_declutter_admin_refund_uses_return_steps.sql |                           WHERE r.order_id = o.id AND r.status = 'returning') THEN false |                           WHERE false) THEN false
 */
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("DEC-238 an admin refund after the handover", () => {
  const decide = flat("declutter_admin_decide_problem");
  const refund = flat("declutter_refund_after_handover");
  const returned = flat("declutter_refund_item_returned");
  const sweep = flat("declutter_refund_request_sweep");
  const final = flat("declutter_sale_final");

  it("inventory floor: all four definitions are read", () => {
    for (const b of [decide, refund, returned, sweep]) expect(b.length).toBeGreaterThan(1000);
    expect(final.length).toBeGreaterThan(400);
  });

  it("never tells anyone to give the item back in the refund notice itself", () => {
    expect(refund).not.toMatch(/give the item back|gives the item back/i);
    expect(refund).toContain("CASE WHEN v_item_back THEN ' The seller has the item back.' ELSE '' END");
  });

  it("an item the buyer still has (not as described or damaged) waits for the return; never got it or already back refunds now", () => {
    expect(decide).toContain("v_return := p.reason IN ('not_as_described', 'damaged') AND v_rq.reason IS DISTINCT FROM 'not_received' AND v_rq.return_dropped_off_at IS NULL AND v_rq.returned_at IS NULL");
    expect(decide).toMatch(/SET status = 'returning', return_agreed_at = COALESCE\(return_agreed_at, now\(\)\), return_by = now\(\) \+ interval '72 hours'/);
    expect(decide).toMatch(/INSERT INTO public\.declutter_refund_requests \(order_id, reason, note, status, answer_by, return_agreed_at, return_by, problem_id, is_seed, admin_refund_reason\)/);
  });

  it("review fix: a return in progress holds the payout even after the problem is decided (checked before declutter_sale_decided)", () => {
    const hold = final.indexOf("WHERE r.order_id = o.id AND r.status = 'returning') THEN false");
    expect(hold).toBeGreaterThan(0);
    expect(hold).toBeLessThan(final.indexOf("WHEN public.declutter_sale_decided(o.id) THEN true"));
  });

  it("the refund goes out on I got it back or at the deadline, under the team's reason", () => {
    expect(returned).toContain("public.declutter_refund_after_handover(o.id, COALESCE(r.admin_refund_reason, 'refund_request_full'), NULL)");
    expect(sweep).toContain("IF r.status = 'returning' AND r.admin_refund_reason IS NOT NULL AND public.declutter_return_backstop_at(r) <= now() THEN v_out := public.declutter_refund_after_handover(d.order_id, r.admin_refund_reason, NULL);");
  });
});
