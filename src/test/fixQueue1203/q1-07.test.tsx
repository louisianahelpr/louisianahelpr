/**
 * Fix queue 12-03, packet Q1-07 (Declutter: Helpr delivery and seller delivers; reviews and strikes). One test per
 * finding, each named by its id. The SQL behaviour is proved red/green in PGlite:
 *   DEC-195, DEC-202, DEC-494: src/test/pglite/q107DeliveryAddressProfile.pglite.mjs (NEW_MIGRATION=skip -> 11 FAIL)
 *   FTU-0973 (the notice), FTU-1262 (helpr_my_delivery_strikes): src/test/pglite/q107CantFinishReasonStrikes.pglite.mjs
 *     (applied 3x, 18 PASS; NEW_MIGRATION=skip -> 9 FAIL)
 * DEC-195 is PART fixed: part 2 (the no-Helpr fallback for a meetup-only seller) waits on Lexi (Fix queue 1203 HOLD).
 *
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql | 'meetup', 'ship', 'delivery')) THEN 'paid_buyer' | 'meetup', 'ship')) THEN 'paid_buyer'
 * @mutate supabase/migrations/20261203235910_q4_15_seller_moved_pickup_in_task_view.sql | WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END | WHEN v_role IN ('helpr', 'customer') THEN t.stuck_choice END
 * @mutate supabase/migrations/20261205181600_public_profile_review_side_job_price_blocked.sql |      OR COALESCE(public.member_under_18(v_p.user_id), true)\n     OR public.is_test_member(v_p.user_id) THEN |      OR public.declutter_member_out(v_p.user_id)\n     OR COALESCE(public.member_under_18(v_p.user_id), true)\n     OR public.is_test_member(v_p.user_id) THEN
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql |      AND p.anonymized_at IS NULL\n     AND NOT COALESCE(public.member_under_18(p.user_id), true) |      AND p.anonymized_at IS NULL\n     AND public.declutter_member_out(p.user_id) IS NOT TRUE\n     AND NOT COALESCE(public.member_under_18(p.user_id), true)
 * @mutate src/lib/i18n/enDeclSell.ts | and the third puts your whole account under review. Backing out | Backing out
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |           late ? tr("ddv.strikeLadder") : tr("ddv.backOutWeekly"), |           late ? null : tr("ddv.backOutWeekly"),
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |                 picked.value === "cant_finish" ? t("ddv.strikeLadder") : null, |                 null,
 * @mutate supabase/migrations/20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql | format('Your Helpr says %s. This is about %s. | format('%sAbout %s.
 * @mutate supabase/migrations/20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql |            WHERE v.user_id = v_uid\n |            WHERE true\n
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (next === 2) return t("ddv.strikeNext2"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (n === 1) return t("ddv.strikes1"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |                 {t(`ddv.cf.l.${r.value}`)} |                 {r.value}
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |                 picked.value === "cant_finish" && strikes.isSuccess ? nextStrikeLine(strikes.data) : null, |                 null,
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (v.stuck_choice === "repost") return t("ddv.cf.backReposted"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {sellerBackOutcome(v)} |         {t("ddv.cf.backCancelled")}
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {stuckReasonLine(v, who) && <p className="text-sm" data-cant-finish-reason="">{stuckReasonLine(v, who)}</p>} |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {v.stuck_note?.trim() && | {false &&
 * @mutate src/pages/user/ReviewsSection.tsx |           {!hasActiveFilter && canReadReviewText && declutterReviewCount > 0 ? ( |           {false ? (
 * @mutate src/pages/user/UserProfile.tsx | declutterReviews={declutterReviewCount} | declutterReviews={0}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { latestFunctionDefs } from "@/test/helpers/rpcErrorInventory";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import type { TaskView } from "@/lib/helprTasks/api";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/postjob/AddressAutocomplete", () => ({ AddressAutocomplete: () => <input aria-label="The right address" /> }));
vi.mock("@/components/ReportDialog", () => ({ default: () => null }));

import { supabase } from "@/integrations/supabase/client";
import { BuyerCantFinishPanel, HelprCantFinish, nextStrikeLine, SellerReturnPanel, sellerBackOutcome, strikeCountLine } from "@/components/declutter/DeliveryCantFinish";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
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

afterEach(() => {
  __resetLangForTests();
  vi.mocked(supabase.rpc).mockReset();
});

describe("fix queue 12-03 Q1-07", () => {
  it("reads the newest SQL definitions", () => {
    expect(defs.size).toBeGreaterThan(500);
    for (const fn of ["declutter_address_access", "handle_for_user"]) {
      expect(defs.get(fn)?.file, fn).toBe("20261203175650_q1_07_delivery_address_strikes_profile.sql");
    }
    // public_profile_by_handle was restated after this packet by Q4-30 (review side, job price, blocked_by_me), every Q1-07 line kept.
    expect(defs.get("public_profile_by_handle")?.file).toBe("20261205181600_public_profile_review_side_job_price_blocked.sql");
    // helpr_task_view was restated after this packet by Q4-15 (seller_moved_pickup), every Q1-07 line kept.
    expect(defs.get("helpr_task_view")?.file).toBe("20261203235910_q4_15_seller_moved_pickup_in_task_view.sql");
    for (const fn of ["helpr_task_cant_finish", "helpr_my_delivery_strikes"]) {
      expect(defs.get(fn)?.file, fn).toBe("20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql");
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
    expect(code("src/components/declutter/DeclutterDeliveryViews.tsx")).toContain('late ? tr("ddv.strikeLadder") : tr("ddv.backOutWeekly"),');
    expect(code("src/components/declutter/DeliveryCantFinish.tsx")).toContain('picked.value === "cant_finish" ? t("ddv.strikeLadder") : null,');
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

  it("FTU-0973: the 'Your Helpr can't get to you' notice says what the Helpr reported", () => {
    const b = body("helpr_task_cant_finish");
    expect(b).toContain("format('Your Helpr says %s. This is about %s. Fix it in Buying within 24 hours");
    expect(b).toContain(", v_why, v_item)");
    // The same buyer-side words as the Buying fix panel (ddv.cf.r.*, "{who} says ...").
    const sqlWords: Record<string, string> = {
      wrong_address: "the address or map pin is wrong",
      cant_get_in: "they can''t get in, like a gate, a code or a locked building",
      nobody_there: "nobody was there and it can''t be left",
      wont_fit: "it won''t fit or isn''t safe to leave there",
    };
    for (const [r, words] of Object.entries(sqlWords)) {
      expect(b).toContain(`WHEN '${r}' THEN '${words}'`);
      expect(enDeclSell[`ddv.cf.r.${r}` as keyof typeof enDeclSell]).toBe(`{who} says ${words.replace(/''/g, "'")}.`);
    }
  });

  it("FTU-1262: helpr_my_delivery_strikes counts the caller's own delivery strikes only", () => {
    const b = body("helpr_my_delivery_strikes");
    expect(b).toContain("v_uid uuid := (SELECT auth.uid());");
    expect(b).toContain("WHERE v.user_id = v_uid AND v.violation_type IN ('delivery_damage', 'delivery_backed_out', 'delivery_no_show')");
    // The same rows helpr_task_give_job_strike counts to pick the rung.
    expect(body("helpr_task_give_job_strike")).toContain("v.violation_type IN ('delivery_damage', 'delivery_backed_out', 'delivery_no_show')");
  });

  it("FTU-1262 / DEC-199: the count and the next strike, in words", () => {
    expect(strikeCountLine(0)).toBe("You have no delivery strikes.");
    expect(strikeCountLine(1)).toBe("You have 1 delivery strike. The next one is a final warning.");
    expect(strikeCountLine(2)).toBe("You have 2 delivery strikes. One more puts your whole account under review.");
    expect(strikeCountLine(3)).toBe("You have 3 delivery strikes, so your account is under review.");
    expect(nextStrikeLine(0)).toBe("This would be your first delivery strike.");
    expect(nextStrikeLine(1)).toBe("This would be your second delivery strike.");
    expect(nextStrikeLine(2)).toBe("This would be delivery strike 3.");
  });

  it("FTU-1262 / DEC-199: the Back out and can't-finish sheets have no hard-coded English left", () => {
    const views = code("src/components/declutter/DeclutterDeliveryViews.tsx");
    for (const english of ["Back out of this delivery?", "costs no strike", "costs a delivery strike"]) expect(views).not.toContain(english);
    const cant = code("src/components/declutter/DeliveryCantFinish.tsx");
    for (const english of ["What's stopping you?", "My vehicle broke down, or I can't finish it myself", "Anything to add?", "This was your one more try"]) {
      expect(cant).not.toContain(english);
    }
  });

  it("FTU-1262 / DEC-199: the can't-finish sheet reads all in Spanish, with which strike it would be", async () => {
    // A test double for the whole client call (not a call site): typed as the client's rpc once, here.
    const fakeRpc = ((name: string) =>
      Promise.resolve(name === "helpr_task_view"
        ? { data: { task_id: "t1", status: "picked_up", problem_open: false, stuck_stage: null }, error: null }
        : name === "helpr_my_delivery_strikes" ? { data: 1, error: null } : { data: null, error: null })) as unknown as typeof supabase.rpc;
    (supabase.rpc as unknown as ReturnType<typeof vi.fn>).mockImplementation(fakeRpc);
    setLang("es");
    await ensureLangLoaded();
    wrap(<HelprCantFinish taskId="t1" userId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "No puedo entregar esto" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Mi vehículo se descompuso, o no puedo terminarla yo" }));
    const then = document.querySelector("[data-cant-finish-then]");
    await waitFor(() => expect(then?.textContent).toContain("Esta sería su segunda falta de entrega."));
    expect(then?.textContent).toBe([esDeclSell["ddv.cf.then.cant_finish"], esDeclSell["ddv.strikeNext2"], esDeclSell["ddv.strikeLadder"]].join(" "));
    const sheet = screen.getByRole("dialog");
    expect(sheet.textContent).toContain("¿Qué se lo impide?");
    expect(sheet.textContent).not.toMatch(/What's stopping|My vehicle|Anything to add|delivery strike/);
  });
});
