/**
 * Fix queue 12-03, packet Q1-07 (Declutter: Helpr delivery and seller delivers; reviews and strikes). One test per
 * finding, each named by its id. The SQL behaviour is proved red/green in PGlite:
 *   DEC-195, DEC-202, DEC-494: src/test/pglite/q107DeliveryAddressProfile.pglite.mjs (NEW_MIGRATION=skip -> 11 FAIL)
 *
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql | 'meetup', 'ship', 'delivery')) THEN 'paid_buyer' | 'meetup', 'ship')) THEN 'paid_buyer'
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql | WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END | WHEN v_role IN ('helpr', 'customer') THEN t.stuck_choice END
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql |      OR COALESCE(public.member_under_18(v_p.user_id), true)\n     OR public.is_test_member(v_p.user_id) THEN |      OR public.declutter_member_out(v_p.user_id)\n     OR COALESCE(public.member_under_18(v_p.user_id), true)\n     OR public.is_test_member(v_p.user_id) THEN
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql |      AND p.anonymized_at IS NULL\n     AND NOT COALESCE(public.member_under_18(p.user_id), true) |      AND p.anonymized_at IS NULL\n     AND public.declutter_member_out(p.user_id) IS NOT TRUE\n     AND NOT COALESCE(public.member_under_18(p.user_id), true)
 * @mutate src/lib/i18n/enDeclSell.ts | and the third puts your whole account under review. Backing out | Backing out
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | unless the seller moved the time. ${tr("ddv.strikeLadder")}` | unless the seller moved the time.`
 * @mutate src/components/declutter/DeliveryCantFinish.tsx | {picked.value === "cant_finish" ? ` ${t("ddv.strikeLadder")}` : ""} |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (v.stuck_choice === "repost") return t("ddv.cf.backReposted"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {sellerBackOutcome(v)} |         {t("ddv.cf.backCancelled")}
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {stuckReasonLine(v, who) && <p className="text-sm" data-cant-finish-reason="">{stuckReasonLine(v, who)}</p>} |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {v.stuck_note?.trim() && | {false &&
 * @mutate src/pages/user/ReviewsSection.tsx |           {!hasActiveFilter && canReadReviewText && declutterReviewCount > 0 ? ( |           {false ? (
 * @mutate src/pages/user/UserProfile.tsx | declutterReviews={declutterReviewCount} | declutterReviews={0}
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { latestFunctionDefs } from "@/test/helpers/rpcErrorInventory";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import type { TaskView } from "@/lib/helprTasks/api";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/postjob/AddressAutocomplete", () => ({ AddressAutocomplete: () => <input aria-label="The right address" /> }));
vi.mock("@/components/ReportDialog", () => ({ default: () => null }));

import { BuyerCantFinishPanel, SellerReturnPanel, sellerBackOutcome } from "@/components/declutter/DeliveryCantFinish";
import { ReviewsSection } from "@/pages/user/ReviewsSection";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const ROOT = resolve(import.meta.dirname, "../../..");
const MIGRATIONS = resolve(ROOT, "supabase/migrations");
const defs = latestFunctionDefs(MIGRATIONS);
const body = (fn: string) => blankSqlComments(defs.get(fn)?.body ?? "").replace(/\s+/g, " ");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}
const task = (over: Partial<TaskView>): TaskView => ({ task_id: "t1", status: "picked_up", problem_open: false, ...over }) as TaskView;

describe("fix queue 12-03 Q1-07", () => {
  it("reads the newest SQL definitions", () => {
    expect(defs.size).toBeGreaterThan(500);
    for (const fn of ["declutter_address_access", "helpr_task_view", "public_profile_by_handle", "handle_for_user"]) {
      expect(defs.get(fn)?.file, fn).toBe("20261203175650_q1_07_delivery_address_strikes_profile.sql");
    }
  });

  it("DEC-195: a Helpr-delivery buyer is never 'paid_buyer', so declutter_item_address never gives them the seller's address", () => {
    expect(body("declutter_address_access")).toContain("AND o.handover NOT IN ('seller_delivery', 'meetup', 'ship', 'delivery')) THEN 'paid_buyer'");
  });

  it("DEC-199: the Deliver rules, the Back out sheet and 'I can't finish' say what a delivery strike leads to", () => {
    const rules = enDeclSell["ddv.rules"];
    for (const words of ["Strikes don't go away", "the second is a final warning", "the third puts your whole account under review",
      "can't finish a delivery you picked up", "3 deliveries in 7 days"]) {
      expect(rules).toContain(words);
    }
    expect(esDeclSell["ddv.rules"]).toContain("toda su cuenta en revisión");
    expect(enDeclSell["ddv.strikeLadder"]).toContain("the third puts your whole account under review");
    expect(code("src/components/declutter/DeclutterDeliveryViews.tsx")).toContain('unless the seller moved the time. ${tr("ddv.strikeLadder")}`');
    expect(code("src/components/declutter/DeliveryCantFinish.tsx")).toContain('{picked.value === "cant_finish" ? ` ${t("ddv.strikeLadder")}` : ""}');
  });

  it("DEC-202: the seller's 'I have it back' sheet says the sale is cancelled only when it is", () => {
    expect(body("helpr_task_view")).toContain("'stuck_choice', CASE WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END");
    expect(sellerBackOutcome({ stuck_fault: "none", stuck_choice: null })).toBe(enDeclSell["ddv.cf.backCancelled"]);
    expect(sellerBackOutcome({ stuck_fault: "helpr", stuck_choice: "refund" })).toBe(enDeclSell["ddv.cf.backCancelled"]);
    expect(sellerBackOutcome({ stuck_fault: "helpr", stuck_choice: "repost" })).toBe(enDeclSell["ddv.cf.backReposted"]);
    expect(sellerBackOutcome({ stuck_fault: "helpr", stuck_choice: null })).toBe(enDeclSell["ddv.cf.backBuyerChooses"]);

    wrap(<SellerReturnPanel taskId="t1" who="Yusef" view={task({ stuck_stage: "returned", stuck_fault: "helpr", stuck_choice: "repost" })} />);
    fireEvent.click(screen.getByRole("button", { name: "I have it back" }));
    expect(screen.getByText(/The sale goes on\./)).toBeInTheDocument();
    expect(screen.queryByText(/The sale is cancelled/)).toBeNull();
  });

  it("FTU-0973: the buyer is told what the Helpr says is wrong before being asked to fix it", () => {
    wrap(<BuyerCantFinishPanel taskId="t1" who="Yusef"
      view={task({ stuck_stage: "waiting_fix", stuck_reason: "cant_get_in", stuck_note: "Gate code didn't work", stuck_fix_by: "2026-12-04T21:00:00Z" })} />);
    expect(screen.getByText("Yusef says they can't get in, like a gate, a code or a locked building.")).toBeInTheDocument();
    expect(screen.getByText('Their note: "Gate code didn\'t work"')).toBeInTheDocument();
    for (const r of ["wrong_address", "cant_get_in", "nobody_there", "wont_fit"] as const) {
      expect(esDeclSell[`ddv.cf.r.${r}`]).toContain("{who}");
    }
  });

  it("DEC-491: an empty job-review panel over Declutter reviews points to them, never 'No reviews yet'", () => {
    const see = vi.fn();
    const noop = () => {};
    render(
      <ReviewsSection reviews={[]} isOwnProfile={false} profileFullName="Sam Seller" reviewCategoryFilter={null} reviewRatingFilter="all"
        reviewVisibleCount={5} onSetReviewCategoryFilter={noop} onSetReviewRatingFilter={noop} onSetReviewVisibleCount={noop}
        onResetVisibleCount={noop} respondingToReview={null} responseText="" onSetResponseText={noop} onStartResponding={noop}
        onCancelResponding={noop} onSaveResponse={noop} savingResponse={false} reviewsHasMore={false} reviewsTotalCount={0}
        trueReviewCount={2} canReadReviewText loadMoreReviews={noop} loadingMoreReviews={false}
        declutterReviews={2} onSeeDeclutterReviews={see} />,
    );
    expect(screen.queryByText("No reviews yet")).toBeNull();
    expect(screen.getByText("No job reviews yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See their Declutter reviews (2)" }));
    expect(see).toHaveBeenCalledTimes(1);
    expect(code("src/pages/user/UserProfile.tsx")).toMatch(/declutterReviews=\{declutterReviewCount\}\s+onSeeDeclutterReviews=\{\(\) => document\.getElementById\(`profile-declutter-\$\{userId\}`\)/);
  });

  it("DEC-494: Declutter strikes no longer hide the public page or its handle", () => {
    expect(body("public_profile_by_handle")).not.toContain("declutter_member_out(v_p.user_id)");
    expect(body("handle_for_user")).not.toContain("declutter_member_out(");
    // Bans still hide both, so the two functions keep agreeing.
    for (const fn of ["public_profile_by_handle", "handle_for_user"]) {
      expect(body(fn)).toContain("p.ban_status IS DISTINCT FROM 'temp_banned'");
      expect(body(fn)).toContain("public.is_test_member(");
    }
  });
});
