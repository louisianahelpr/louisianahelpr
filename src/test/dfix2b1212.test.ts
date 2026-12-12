/**
 * Declutter fix round 2 (12-12), lane dfix2-b. One test per finding, each named with its id.
 *
 * DEC-584: a problem on a free claim ($0 order, paid_with 'free') showed "Paid $0.00", the card-fee rules and the
 * "Pay the seller" / "Refund the buyer" buttons. Now it says "Free item", hides the fee rules and the part refund, and
 * the two decisions read "Let the handover stand" / "Cancel the pickup", with a confirm that says no money moves.
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | return d?.total_cents === 0; | return false;
 * @mutate src/components/admin/settings/DeclutterProblemConfirm.tsx | const free = d?.total_cents === 0 && | const free = false &&
 *
 * DEC-224: "Deliveries you can take" (DeliverView sends no position until "Nearest first") listed every delivery
 * statewide, soonest first, no miles. helpr_tasks_open_near now falls back to the Helpr's saved area (profiles
 * latitude / longitude, rounded to 2 places), as helpr_go_online does. Backend proof:
 * src/test/pglite/helprOpenDeliveriesSavedArea.pglite.mjs (3x replay; NEW_MIGRATION=skip RED, 2 [fix] checks).
 *
 * @mutate supabase/migrations/20261212191152_helpr_open_deliveries_nearest_saved_area.sql |   IF v_lat IS NULL THEN\n    SELECT round | IF false THEN\n    SELECT round
 *
 * DEC-033: unique views counted a guest who then signed in as two people, and counted the seller's own signed-out
 * look. A member's view now carries the device id (itemViews.ts), and declutter_record_item_view drops that device's
 * guest views of this item and of the member's own items. Backend proof:
 * src/test/pglite/declutterItemViewsOnePerson.pglite.mjs (3x replay; NEW_MIGRATION=skip RED).
 *
 * @mutate supabase/migrations/20261212191645_declutter_item_views_one_person_per_device.sql | AND (i.id = p_item_id OR i.seller_id = v_uid); | AND false;
 *
 * DEC-031 (part): a saved search's name was fixed to the default; its sheet now has a Name field and Save name, which
 * updates saved_searches.name (prod 12-12: authenticated holds UPDATE on name; policy = own rows). Changing the
 * filters in place is still open.
 *
 * @mutate src/pages/profile/SavedSearchesTab.tsx | mutationFn: () => updateSavedSearch(userId, search!.id, { name: newName }), | mutationFn: async () => {},
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { decisionWords } from "@/components/admin/settings/DeclutterProblemConfirm";
import { isFreeOrder } from "@/components/admin/settings/DeclutterProblemsCard";
import type { AdminProblemDetail } from "@/lib/declutter/handover";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

const detail = (total: number) => ({ total_cents: total, items_cents: total, premium_cents: 0, delivery_cents: 0 }) as unknown as AdminProblemDetail;

describe("DEC-584: a problem on a free claim talks about the handover, not money", () => {
  it("a $0 order is a free claim; a paid one is not", () => {
    expect(isFreeOrder(detail(0))).toBe(true);
    expect(isFreeOrder(detail(2500))).toBe(false);
    expect(isFreeOrder(null)).toBe(false);
  });

  it("the confirm says the handover stands or the pickup is cancelled, and that no money moves", () => {
    const stand = decisionWords({ decision: "pay_seller", fault: "none", strike: false, falseReporter: null, partCents: null, detail: detail(0) });
    const cancel = decisionWords({ decision: "refund_buyer", fault: "seller", strike: false, falseReporter: null, partCents: null, detail: detail(0) });
    expect(stand).toContain("The free handover stands.");
    expect(cancel).toContain("The free pickup is cancelled.");
    for (const w of [stand, cancel]) {
      expect(w).toContain("No money moves.");
      expect(w).not.toMatch(/card fee|\$0\.00|moves real money/);
    }
    // A paid order keeps its money words.
    const paid = decisionWords({ decision: "refund_buyer", fault: "seller", strike: false, falseReporter: null, partCents: null, detail: detail(2500) });
    expect(paid).toContain("card fee");
  });

  it("the card swaps the Paid line, fee rules, part refund and button words on a free claim", () => {
    const src = read("src/components/admin/settings/DeclutterProblemsCard.tsx");
    expect(src).toContain('isFreeOrder(d) ? <p className="text-ds-13" data-free-claim="">Free item</p>');
    expect(src).toContain('{!free && <p className="text-ds-11 text-muted-foreground" data-fee-rules="">');
    expect(src).toContain('const canPart = row.detail?.order_status === "handed_over" && !free;');
    expect(src).toContain('{free ? "Let the handover stand" : "Pay the seller"}');
    expect(src).toContain('{free ? "Cancel the pickup" : "Refund the buyer"}');
    expect(src).toContain('"Decided: the free pickup is cancelled."');
    expect(src.match(/\bfree\b/g)?.length ?? 0).toBeGreaterThan(6);
  });
});

describe("DEC-224: Deliveries you can take starts from the Helpr's saved area", () => {
  const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
  const body = blankSqlComments(defs.get("helpr_tasks_open_near")?.stmt ?? "").replace(/\s+/g, " ");
  it("the newest helpr_tasks_open_near reads the saved area when no position is sent", () => {
    expect(body.length).toBeGreaterThan(400);
    expect(body).toContain("IF v_lat IS NULL THEN SELECT round(pr.latitude::numeric, 2), round(pr.longitude::numeric, 2) INTO v_lat, v_lng FROM public.profiles pr WHERE pr.user_id = v_uid");
    // Miles and order use the resolved origin, never the raw argument.
    expect(body).toContain("CASE WHEN v_lat IS NULL THEN NULL ELSE greatest(1, ceil(public.helpr_task_distance_m(v_lat, v_lng,");
    expect(body).toContain("ORDER BY CASE WHEN v_lat IS NULL THEN 0 ELSE public.helpr_task_distance_m(v_lat, v_lng,");
  });
});

describe("DEC-033: one person, one view, and never the seller's own signed-out look", () => {
  const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
  const body = blankSqlComments(defs.get("declutter_record_item_view")?.stmt ?? "").replace(/\s+/g, " ");
  it("a member's call drops this device's guest views of the item and of the member's own items", () => {
    expect(body.length).toBeGreaterThan(400);
    expect(body).toContain("IF p_device_id IS NOT NULL THEN DELETE FROM public.declutter_item_views v USING public.declutter_items i WHERE v.device_id = p_device_id AND v.viewer_id IS NULL AND i.id = v.item_id AND (i.id = p_item_id OR i.seller_id = v_uid); END IF;");
    // It runs in the member branch, before the seller / admin / test returns, so the seller's own call cleans up too.
    expect(body.indexOf("IF p_device_id IS NOT NULL THEN DELETE")).toBeGreaterThan(body.indexOf("IF v_uid IS NOT NULL THEN"));
    expect(body.indexOf("IF p_device_id IS NOT NULL THEN DELETE")).toBeLessThan(body.indexOf("IF v_uid = v_seller"));
  });
  it("the item page sends the device id for a member too", () => {
    const src = read("src/lib/declutter/itemViews.ts");
    expect(src).toContain("const device = viewerDeviceId();");
    expect(src).not.toContain("signedIn ? null : viewerDeviceId()");
  });
});

describe("DEC-031: a saved search can be renamed from its sheet", () => {
  const src = read("src/pages/profile/SavedSearchesTab.tsx");
  const sheet = src.slice(src.indexOf("function SearchSheet("));
  it("the sheet has a Name field that saves the trimmed name", () => {
    expect(sheet.length).toBeGreaterThan(500);
    expect(sheet).toContain("mutationFn: () => updateSavedSearch(userId, search!.id, { name: newName }),");
    expect(sheet).toContain('const newName = (draft ?? "").trim().slice(0, SAVED_SEARCH_NAME_MAX);');
    expect(sheet).toContain('data-saved-search-rename=""');
    expect(sheet).toContain("<Input value={draft ?? search.name} maxLength={SAVED_SEARCH_NAME_MAX}");
    expect(sheet).toContain("disabled={busy || !newName || newName === search.name}");
    expect(read("src/lib/savedSearches.ts")).toMatch(/patch: \{ notify_enabled\?: boolean; notify_email\?: boolean; name\?: string \}/);
  });
});
