/**
 * The admin "Declutter problems" card reads everything it needs to decide in one admin-only call (Declutter
 * audit 2 SH2-4; lead's A2-13; migration 20261028195212). It used to read declutter_problems alone, so an admin
 * saw "Order d07a84de" and a note: no item, amounts, photos or names.
 *
 * Reads the EFFECTIVE definition (helpers/effectiveFunctionDefs). Backend proof on a real database:
 * src/test/pglite/declutterAdminOpenProblems.pglite.mjs (3x; 14 FAIL without the migration; RED on 9 planted
 * defects: no admin check, decided problems shown, test orders shown, not the first photo, full names, a wrong
 * Helpr flag, a switch gate, newest first, anon granted).
 */
// @mutate supabase/migrations/20261213073124_dec604_admin_open_problems_one_read.sql |   IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN\n    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';\n  END IF;\n  RETURN QUERY\n    SELECT p.id, p.order_id |   IF false THEN\n    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';\n  END IF;\n  RETURN QUERY\n    SELECT p.id, p.order_id
// @mutate supabase/migrations/20261213073124_dec604_admin_open_problems_one_read.sql |        AND (COALESCE(p_include_test, false) OR NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id))) |        AND true
// @mutate supabase/migrations/20261213073124_dec604_admin_open_problems_one_read.sql |      WHERE p.status = 'open' |      WHERE true
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const DEFS = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const flat = blankSqlComments(DEFS.get("declutter_admin_open_problems")?.stmt ?? "").replace(/\s+/g, " ");

/** The columns builder 3's card reads (lead 2026-10-28), in order. */
const COLUMNS = ["problem_id", "order_id", "reporter_side", "reason", "note", "problem_photo_paths", "reported_at", "handover",
  "order_status", "items_cents", "bundle_discount_cents", "delivery_cents", "premium_cents", "tax_cents", "total_cents", "paid_at",
  "item_titles", "item_photo_paths", "buyer_id", "buyer_name", "seller_id", "seller_name", "set_out_photo_path", "set_out_at",
  "picked_up_photo_path", "picked_up_at", "picked_up_distance_m", "confirmed_at", "confirmed_by", "helpr_delivery",
  // D2-3 / D2-14 (20261029231235): the other side's words and photos, and the seller's last part offer.
  "other_side_note", "other_side_photo_paths", "refund_offer_cents",
  // DEC-155 (fix queue 12-03 Q1-06 review, 20261203201746): the porch photo from a missed pickup.
  "missed_set_out_photo_path",
  // DEC-257 / DEC-244 / DEC-577 (fix queue 12-03 Q4-55, 20261209205500): what the buyer asked for, the refund request
  // behind the problem, and each side's active Declutter strikes.
  "buyer_wants", "refund_reason", "refund_note", "refund_photo_paths", "refund_status", "return_way", "return_dropped_off_at",
  "return_photo_path", "returned_photo_path", "refund_seller_note", "buyer_strikes", "seller_strikes",
  // DEC-236 (20261213072439): the buyer's own side of a Helpr- or system-reported problem.
  "buyer_side_note", "buyer_side_photo_paths",
  // DEC-604 (20261213073124): each problem's case facts and chat, so the card makes no per-problem read.
  "case_facts", "talk"];

describe("admin Declutter problems: one admin-only read with the whole case", () => {
  it("reads the definition (floor)", () => {
    expect(flat.length).toBeGreaterThan(1500);
    expect(COLUMNS.length).toBeGreaterThan(25);
  });

  it("returns every column the card reads, in order", () => {
    const table = /RETURNS TABLE\((.*?)\) LANGUAGE/.exec(flat)?.[1] ?? "";
    expect(table.split(",").map((c) => c.trim().split(" ")[0])).toEqual(COLUMNS);
  });

  it("admins only, checked first; no switch gate (row 62)", () => {
    expect(flat).toMatch(/AS \$fn\$ BEGIN IF NOT public\.has_role\(\(SELECT auth\.uid\(\)\), 'admin'::public\.app_role\) THEN RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';/);
    expect(flat).not.toContain("require_feature");
  });

  it("open problems only, test orders only on request, names as the app shows them", () => {
    // DEC-257 (Q4-55): safety reports first, then oldest first.
    // DEC-586 (20261212190030): a test buyer or seller (is_test_subject) is left out too, not only an is_seed order.
    expect(flat).toContain("WHERE p.status = 'open' AND (COALESCE(p_include_test, false) OR NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id))) ORDER BY (p.reason = 'safety') DESC, p.created_at, p.id;");
    expect(flat).toContain("public.member_display_name(bp.full_name)");
    expect(flat).toContain("public.member_display_name(sp.full_name)");
    expect(flat).toContain("o.handover = 'delivery', p.other_side_note, p.other_side_photo_paths, rr.offer_cents, h.missed_set_out_photo_path, p.buyer_wants, rr.reason, rr.note, rr.photo_paths, rr.status, rr.return_way, rr.return_dropped_off_at, rr.return_photo_path, rr.returned_photo_path, rr.seller_note, CASE WHEN o.buyer_id IS NULL THEN NULL ELSE public.declutter_active_strike_count(o.buyer_id) END, CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.declutter_active_strike_count(o.seller_id) END, p.buyer_side_note, p.buyer_side_photo_paths, "
      + "CASE WHEN p_with_case THEN (SELECT to_jsonb(c) FROM public.declutter_admin_problem_case(p.id) c LIMIT 1) END, "
      + "CASE WHEN p_with_case THEN (SELECT COALESCE(jsonb_agg(to_jsonb(t) - 'ordinality' ORDER BY t.ordinality), '[]'::jsonb) "
      + "FROM public.declutter_admin_problem_talk(p.id) WITH ORDINALITY t) END FROM public.declutter_problems p");
    expect(flat).toContain("LEFT JOIN public.declutter_refund_requests rr ON rr.order_id = o.id");
  });
});
