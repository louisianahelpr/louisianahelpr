/**
 * DEC-572 (Declutter deep audit 12-03): a reported listing a buyer had reserved or paid for could not be acted on:
 * Take It Down refuses it and its error told the admin to open a problem admins cannot open. Now the reports queue
 * shows "Stop this sale" for a reserved or sold listing (declutter_admin_stop_sale, 20261213071933): not paid, it
 * comes down and the buyer is not charged; paid, a system problem holds the money for the Problems card.
 * The SQL runs verbatim 3x in src/test/pglite/dec572AdminStopSale.pglite.mjs (ALL PASS; 16 FAILED with
 * NEW_MIGRATION=skip).
 *
 * @mutate src/components/admin/adminReports/reportedListings.ts |   return !!listing && ["reserved", "sold"].includes(listing.status); |   return !!listing && ["reserved"].includes(listing.status);
 * @mutate src/components/admin/AdminReports.tsx |                     {report.reported_listing_sale_stop_ok && ( |                     {false && (
 * @mutate supabase/migrations/20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql |       UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'not_payable', closed_at = v_at | UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'superseded', closed_at = v_at
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { listingCanComeDown, listingSaleCanStop } from "@/components/admin/adminReports/reportedListings";
import type { ReportedListing } from "@/lib/declutter/api";

const NEWEST = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
const read = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));
const listing = (status: string) => ({ item_id: "i", title: "Lamp", seller_id: "s", status, is_seed: false }) as ReportedListing;

describe("DEC-572: an admin can stop a reported listing's sale once a buyer reserved or paid for it", () => {
  it("every listing status has exactly one admin action or none", () => {
    const statuses = ["draft", "pending_review", "live", "paused", "reserved", "sold", "completed", "removed", "rejected"];
    const both = statuses.filter((s) => listingCanComeDown(listing(s)) && listingSaleCanStop(listing(s)));
    expect(both).toEqual([]);
    expect(statuses.filter((s) => listingSaleCanStop(listing(s)))).toEqual(["reserved", "sold"]);
    expect(listingSaleCanStop(undefined)).toBe(false);
  });

  it("the reports queue flags and shows Stop this sale", () => {
    expect(read("src/components/admin/adminReports/fetchReports.ts"))
      .toContain("reported_listing_sale_stop_ok: r.reported_type === LISTING_REPORT && listingSaleCanStop(listings.get(r.reported_id)),");
    const ui = read("src/components/admin/AdminReports.tsx");
    const at = ui.indexOf("{report.reported_listing_sale_stop_ok && (");
    expect(at).toBeGreaterThan(0);
    expect(ui.slice(at, at + 300)).toContain("<DeclutterStopSale itemId={report.reported_id} reportId={report.id}");
    expect(read("src/lib/declutter/api.ts")).toContain('supabase.rpc("declutter_admin_stop_sale"');
  });

  it("the take-down refusal no longer points to a problem path admins cannot open, and every refusal has words", () => {
    const copy = read("src/components/admin/adminRpcErrorCopy.ts");
    expect(copy).not.toContain("Handle it as a problem on the order.");
    expect(copy).toContain("Use Stop this sale instead.");
    const sql = blankSqlComments(NEWEST.get("declutter_admin_stop_sale")!.stmt);
    const codes = [...new Set([...sql.matchAll(/RAISE EXCEPTION '([a-z_]+)'/g)].map((m) => m[1]))];
    expect(codes.length).toBeGreaterThan(6);
    const block = copy.slice(copy.indexOf("declutter_admin_stop_sale: {"), copy.indexOf("},", copy.indexOf("declutter_admin_stop_sale: {")));
    for (const c of codes) expect(block, c).toContain(`${c}:`);
  });

  it("the newest SQL: unpaid closes the order not_payable and removes the listing; paid opens a system problem", () => {
    const d = NEWEST.get("declutter_admin_stop_sale");
    // DBU-15 restated it: only the money sentence in its notices moved.
    expect(d?.file).toBe("20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql");
    const sql = blankSqlComments(d!.stmt);
    expect(sql).toContain("close_reason = 'not_payable'");
    expect(sql).toMatch(/UPDATE public\.declutter_items SET status = 'removed'/);
    expect(sql).toMatch(/INSERT INTO public\.declutter_problems \(order_id, reporter_id, reporter_side, reason, note, photo_paths, is_seed\)\s+VALUES \(o\.id, NULL, 'system', 'other'/);
    expect(sql).toMatch(/has_role\(v_uid, 'admin'::public\.app_role\)/);
  });
});
