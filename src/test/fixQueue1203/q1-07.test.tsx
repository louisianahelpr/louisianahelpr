/**
 * Fix queue 12-03, packet Q1-07 (Declutter: Helpr delivery and seller delivers; reviews and strikes). One test per
 * finding, each named by its id. The SQL behaviour is proved red/green in PGlite:
 *   DEC-195, DEC-202, DEC-494: src/test/pglite/q107DeliveryAddressProfile.pglite.mjs (applied 3x, 31 PASS;
 *     NEW_MIGRATION=skip -> 16 FAIL; the profile_page_hidden follow-up 20261210120000 alone left out -> 5 FAIL)
 *   FTU-0973 (the notice), FTU-1262 (helpr_my_delivery_strikes): src/test/pglite/q107CantFinishReasonStrikes.pglite.mjs
 *     (applied 3x, 18 PASS; NEW_MIGRATION=skip -> 9 FAIL)
 *   DEC-493 (Declutter reviews on /u): src/test/pglite/q107DeclutterProfileReviews.pglite.mjs (applied 3x, 22 PASS;
 *     NEW_MIGRATION=skip -> 20 FAIL; each Declutter rule planted out goes red)
 * DEC-195 is PART fixed: part 2 (the no-Helpr fallback for a meetup-only seller) waits on Lexi (Fix queue 1203 HOLD).
 *
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql | 'meetup', 'ship', 'delivery')) THEN 'paid_buyer' | 'meetup', 'ship')) THEN 'paid_buyer'
 * @mutate supabase/migrations/20261210120000_q1_07_profile_page_hidden_no_declutter_strikes.sql | AND NOT COALESCE(public.member_under_18(p_user_id), true) | AND NOT public.declutter_member_out(p_user_id) AND NOT COALESCE(public.member_under_18(p_user_id), true)
 * @mutate supabase/migrations/20261209210500_task_view_end_reason.sql | WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END | WHEN v_role IN ('helpr', 'customer') THEN t.stuck_choice END
 * @mutate supabase/migrations/20261228063351_public_page_counts_crews_and_live_badges.sql |      OR COALESCE(public.member_under_18(v_p.user_id), true)\n     OR public.is_test_member(v_p.user_id) THEN |      OR public.declutter_member_out(v_p.user_id)\n     OR COALESCE(public.member_under_18(v_p.user_id), true)\n     OR public.is_test_member(v_p.user_id) THEN
 * @mutate supabase/migrations/20261203175650_q1_07_delivery_address_strikes_profile.sql |      AND p.anonymized_at IS NULL\n     AND NOT COALESCE(public.member_under_18(p.user_id), true) |      AND p.anonymized_at IS NULL\n     AND public.declutter_member_out(p.user_id) IS NOT TRUE\n     AND NOT COALESCE(public.member_under_18(p.user_id), true)
 * @mutate src/lib/i18n/enDeclSell.ts | and the third puts your whole account under review. Strikes don't go away | Strikes don't go away
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |           late ? tr("ddv.strikeLadder") : tr("ddv.backOutWeekly"), |           late ? null : tr("ddv.backOutWeekly"),
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |                 picked.value === "cant_finish" ? t("ddv.strikeLadder") : null, |                 null,
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql | format('Your Helpr says %s. This is about %s. | format('%sAbout %s.
 * @mutate supabase/migrations/20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql |            WHERE v.user_id = v_uid\n |            WHERE true\n
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (next === 2) return t("ddv.strikeNext2"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (n === 1) return t("ddv.strikes1"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |                 {t(`ddv.cf.l.${r.value}`)} |                 {r.value}
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |                 picked.value === "cant_finish" && strikes.isSuccess ? nextStrikeLine(strikes.data) : null, |                 null,
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   if (v.stuck_choice === "repost") return t("ddv.cf.backReposted"); |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {sellerBackOutcome(v)} |         {t("ddv.cf.backCancelled")}
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {stuckReasonLine(v, who) && <p className="text-ds-13" data-cant-finish-reason="">{stuckReasonLine(v, who)}</p>} |
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |         {v.stuck_note?.trim() && | {false &&
 * @mutate src/pages/user/ReviewsSection.tsx |           {!hasActiveFilter && canReadReviewText && declutterReviewCount > 0 ? ( |           {false ? (
 * @mutate src/pages/user/UserProfile.tsx | declutterReviews={declutterReviewCount} | declutterReviews={0}
 * @mutate supabase/migrations/20261228063351_public_page_counts_crews_and_live_badges.sql | AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)\n       -- CHANGED (DEC-498): get_public_profile_stats' new rule | AND true\n       -- CHANGED (DEC-498): get_public_profile_stats' new rule
 * @mutate supabase/migrations/20261228063351_public_page_counts_crews_and_live_badges.sql |     'declutter', jsonb_build_object( |     'declutter_off', jsonb_build_object(
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx |   if (dcReviews > 0) tabs.push( |   if (false) tabs.push(
 * @mutate src/components/profile/publicProfile/PublicProfileDeclutterReviews.tsx |                 {signedIn && ( |                 {true && (
 * @mutate src/pages/u/PublicProfilePage.tsx |   if (dc) parts.push(dc); |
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
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { PublicProfileDeclutterReviews, declutterTrustPart } from "@/components/profile/publicProfile/PublicProfileDeclutterReviews";
import { profileTabs } from "@/components/profile/publicProfile/PublicProfileTabs";
import type { PublicDeclutter, PublicProfile } from "@/lib/profileLink/api";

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
    // ...and again by this packet's DEC-493 (Declutter reviews on /u), every earlier line kept.
    // Q4-34 (20261208040000) restates it with the refunded-in-full rule and DEC-499's "N sold" rules only.
    // Owner 12-10 (20261210225145) restates it to add sold-elsewhere items to "N sold" only.
    // Audit 12-27 (PRO-04, PRO-10) restates it to count crew jobs and hide expired badges, every earlier line kept.
    expect(defs.get("public_profile_by_handle")?.file).toBe("20261228063351_public_page_counts_crews_and_live_badges.sql");
    // helpr_task_view was restated after this packet by Q4-15 (seller_moved_pickup), every Q1-07 line kept. Q3-19 (FTU-1275 / FTU-0998, who is coming) restated it again, with the stuck_choice rule verbatim.
    expect(defs.get("helpr_task_view")?.file).toBe("20261209210500_task_view_end_reason.sql");
    expect(defs.get("helpr_my_delivery_strikes")?.file).toBe("20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql");
    // helpr_task_cant_finish was restated after this packet by Q1-24 (SHO-252, the Shops branch), every Q1-07 line kept.
    expect(defs.get("helpr_task_cant_finish")?.file).toBe("20261221210904_shops_notices_name_and_open_the_order.sql"); // Q5-16, then SHO-488 (shop delivery links), restated it
  });

  it("DEC-195: a Helpr-delivery buyer is never 'paid_buyer', so declutter_item_address never gives them the seller's address", () => {
    expect(body("declutter_address_access")).toContain("AND o.handover NOT IN ('seller_delivery', 'meetup', 'ship', 'delivery')) THEN 'paid_buyer'");
  });

  it("DEC-199: the Deliver rules, the Back out sheet and 'I can't finish' say what a delivery strike leads to", () => {
    const rules = [enDeclSell["ddv.rule.warn"], enDeclSell["ddv.rule.when"], enDeclSell["ddv.rule.limits"]].join(" ");
    // FTUD-116: the bullets lead with the first strike being only a warning.
    expect(enDeclSell["ddv.rule.warn"]).toMatch(/^Your first delivery strike is just a warning/);
    for (const words of ["Strikes don't go away", "the second is a final warning", "the third puts your whole account under review",
      "unable to finish a delivery you picked up", "3 deliveries in 7 days",
      // FTUD-170 (M10): a delivery strike is a separate count from Declutter strikes.
      "separate from Declutter strikes"]) {
      expect(rules).toContain(words);
    }
    expect(esDeclSell["ddv.rule.warn"]).toContain("toda su cuenta en revisión");
    expect(enDeclSell["ddv.strikeLadder"]).toContain("the third puts your whole account under review");
    expect(code("src/components/declutter/DeclutterDeliveryViews.tsx")).toContain('late ? tr("ddv.strikeLadder") : tr("ddv.backOutWeekly"),');
    expect(code("src/components/declutter/DeliveryCantFinish.tsx")).toContain('picked.value === "cant_finish" ? t("ddv.strikeLadder") : null,');
  });

  it("DEC-202: the seller's 'I have it back' sheet says the sale is cancelled only when it is", () => {
    expect(body("helpr_task_view")).toContain("'stuck_choice', CASE WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END");
    expect(sellerBackOutcome({ stuck_fault: "none", stuck_choice: null })).toBe(enDeclDeliver["ddv.cf.backCancelled"]);
    expect(sellerBackOutcome({ stuck_fault: "helpr", stuck_choice: "refund" })).toBe(enDeclDeliver["ddv.cf.backCancelled"]);
    expect(sellerBackOutcome({ stuck_fault: "helpr", stuck_choice: "repost" })).toBe(enDeclDeliver["ddv.cf.backReposted"]);
    expect(sellerBackOutcome({ stuck_fault: "helpr", stuck_choice: null })).toBe(enDeclDeliver["ddv.cf.backBuyerChooses"]);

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

  it("DEC-494: profile_page_hidden (the work photos' page gate) agrees, so picked job photos stay on the page", () => {
    const b = body("profile_page_hidden");
    expect(b.length).toBeGreaterThan(200);
    expect(b).not.toContain("declutter_member_out(");
    expect(b).toContain("p.ban_status IS DISTINCT FROM 'temp_banned'");
    expect(b).toContain("public.is_test_member(p_user_id)");
    expect(b).toContain("public.member_under_18(p_user_id)");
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
    expect(then?.textContent).toBe([esDeclDeliver["ddv.cf.then.cant_finish"], esDeclSell["ddv.strikeNext2"], esDeclSell["ddv.strikeLadder"]].join(" "));
    const sheet = screen.getByRole("dialog");
    expect(sheet.textContent).toContain("¿Qué se lo impide?");
    expect(sheet.textContent).not.toMatch(/What's stopping|My vehicle|Anything to add|delivery strike/);
  });

  it("DEC-493: /u's read carries the member's Declutter reviews under the seller card's rules, never a reviewer id", () => {
    const b = body("public_profile_by_handle");
    expect(b).toContain("FROM public.declutter_reviews r JOIN public.declutter_orders o ON o.id = r.order_id");
    // The Declutter half of get_public_profile_stats, rule for rule, so Helpr + poster + Declutter = the card's count.
    const stats = body("get_public_profile_stats");
    for (const rule of ["o.status = 'handed_over'", "o.handed_over_at <= now() - interval '14 days'", "removed_at IS NULL",
      "o.is_seed IS NOT TRUE", "public.is_test_member(", "public.profile_review_same_person("]) {
      expect(b, rule).toContain(rule);
      expect(stats, rule).toContain(rule);
    }
    expect(b).toContain("AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)");
    expect(b).toMatch(/'declutter', jsonb_build_object\( 'sold', .*'review_total', .*'reviews', coalesce\(v_dc_reviews/);
    const review = /jsonb_build_object\( 'id', d\.id,(.*?)\) AS obj/.exec(b)?.[1] ?? "";
    expect(review).toContain("'stars', d.stars");
    expect(review).not.toMatch(/reviewer_id|reviewer_name|order_id/);
    // A guest reads comments with contact details masked, as job titles.
    expect(review).toContain("WHEN (SELECT auth.uid()) IS NULL THEN public.mask_guest_contact(d.comment)");
  });

  const dc: PublicDeclutter = {
    sold: 6, review_total: 5, avg_rating: 4.6, buyer_total: 4, buyer_avg: 4.75, seller_total: 1, seller_avg: 4,
    reviews: [
      { id: "r1", side: "buyer", stars: 5, comment: "Chair was just like the photos.", created_at: "2026-11-20T15:00:00Z", tags: ["as_described"] },
      { id: "r2", side: "buyer", stars: 4, comment: "Easy porch pickup.", created_at: "2026-11-10T15:00:00Z", tags: ["easy_pickup", "as_described"] },
      { id: "r3", side: "buyer", stars: 5, comment: "Friendly.", created_at: "2026-11-05T15:00:00Z", tags: [] },
      { id: "r4", side: "buyer", stars: 5, comment: "Fourth comment.", created_at: "2026-11-01T15:00:00Z", tags: [] },
      { id: "r5", side: "seller", stars: 4, comment: null, created_at: "2026-10-01T15:00:00Z", tags: ["paid_fast"] },
    ],
  };

  it("DEC-493: the Declutter reviews show on /u: both sides, stars, tags, comments, sold; Report only when signed in", () => {
    const { unmount } = render(<PublicProfileDeclutterReviews d={dc} signedIn={false} />);
    const box = screen.getByTestId("pp-declutter-reviews");
    expect(box.textContent).toContain("Declutter reviews · 5");
    expect(box.textContent).toContain("6 sold");
    expect(box.querySelector('[data-pp-dc-group="From buyers"]')?.textContent).toContain("4.8· 4 reviews");
    expect(box.querySelector('[data-pp-dc-group="From sellers"]')?.textContent).toContain("4.0· 1 review");
    expect(box.textContent).toContain("As described (2)");
    expect(box.textContent).toContain("Chair was just like the photos.");
    expect(screen.getAllByText(/stars · Nov 2026/).length).toBe(3);
    expect(box.textContent).not.toContain("Fourth comment.");
    expect(screen.queryByRole("button", { name: "Report" })).toBeNull();
    fireEvent.click(screen.getByTestId("pp-dc-more"));
    expect(box.textContent).toContain("Fourth comment.");
    unmount();
    render(<PublicProfileDeclutterReviews d={dc} signedIn />);
    expect(screen.getAllByRole("button", { name: "Report" }).length).toBe(3);
  });

  it("DEC-493: the phone gets a Reviews tab right after For sale, and the trust line names the Declutter rating", () => {
    const p = { listings: [{ id: "i1" }], listing_count: 1, jobs: [{ id: "j1" }], job_count: 1, wanted: [], portfolio_urls: [],
      helpr: { jobs_done: 0, categories: [], reviews: [] }, declutter: dc } as unknown as PublicProfile;
    expect(profileTabs(p, { isMe: false, skillCount: 0 }).map((t) => [t.key, t.count ?? null])).toEqual([["sale", 1], ["reviews", 5], ["jobs", 1]]);
    expect(profileTabs({ ...p, declutter: { ...dc, review_total: 0 } }, { isMe: false, skillCount: 0 }).map((t) => t.key)).toEqual(["sale", "jobs"]);
    expect(declutterTrustPart(dc)).toBe("4.6 (5 Declutter reviews)");
    expect(declutterTrustPart({ ...dc, review_total: 1, avg_rating: 4 })).toBe("4.0 (1 Declutter review)");
    expect(declutterTrustPart(undefined)).toBe("");
    const page = code("src/pages/u/PublicProfilePage.tsx");
    expect(page).toContain('<Pane hidden={hide("reviews")}>');
    expect(page).toContain("<PublicProfileDeclutterReviews d={p.declutter!} signedIn={signedIn}");
    expect(page).toMatch(/const dc = declutterTrustPart\(p\.declutter\);\s+if \(dc\) parts\.push\(dc\);/);
    // Every new word in English and Spanish.
    const keys = Object.keys(enPublic).filter((k) => k.startsWith("pub.pp.dc") || k === "pub.pp.tabReviews");
    expect(keys.length).toBe(13);
    for (const k of keys) expect((esPublic as Record<string, string>)[k], k).toBeTruthy();
  });

  it("DEC-493: a Spanish reader gets the Declutter reviews in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<PublicProfileDeclutterReviews d={dc} signedIn />);
    const box = screen.getByTestId("pp-declutter-reviews");
    expect(box.textContent).toContain("Reseñas de Declutter · 5");
    expect(box.textContent).toContain("De compradores");
    expect(box.textContent).toContain("6 vendidos");
    expect(box.textContent).not.toMatch(/From buyers|reviews|stars ·/);
    expect(screen.getAllByRole("button", { name: "Reportar" }).length).toBe(3);
  });
});
