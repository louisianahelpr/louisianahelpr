/**
 * Fix queue 1203, packet Q4-34 (Declutter reviews, seller badges, strikes).
 *
 * SQL (20261208040000_declutter_reviews_badges_close_and_notify.sql) reads the EFFECTIVE definition of each function
 * (newest CREATE, comments blanked). Behaviour in real Postgres: src/test/pglite/q434DeclutterReviewsBadges.pglite.mjs
 * (16 FAIL with NEW_MIGRATION=skip, ALL PASS with the migration applied 3x).
 * The review sheet (DeclutterReviewForm) and the strike notice (DeclutterTabHeads) render for real with their reads
 * stood in for.
 *
 * @mutate supabase/migrations/20261212020404_ftud_280_281_with_q5_39_reviews.sql | IF o.handed_over_at IS NOT NULL AND o.handed_over_at <= now() - interval '14 days' THEN | IF false THEN
 * @mutate supabase/migrations/20261212020404_ftud_280_281_with_q5_39_reviews.sql |      AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)\n     AND o.status = 'handed_over' |      AND o.status = 'handed_over'
 * @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql | CREATE TRIGGER trg_declutter_reviews_notify_reviewee | CREATE TRIGGER trg_declutter_reviews_notify_reviewee_off
 * @mutate src/components/declutter/DeclutterReviewForm.tsx |   const checkEnds = useBuyerCheckWindow(orderId, side === "buyer"); |   const checkEnds = useBuyerCheckWindow(orderId, side === "buyer" && !refundSwitch);
 * @mutate src/components/declutter/DeclutterReviewForm.tsx |     if (stars === 0) { toast(t("dcr.tapFirst")); return; } |     if (stars === 0) return;
 * @mutate src/components/declutter/DeclutterReviewForm.tsx |   const low = stars > 0 && stars <= 2; |   const low = false;
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |   const title = n > 3 ? t("dsl.strike.many", { n }) : t("dsl.sw.strikesNow", { n }); |   const title = t("dsl.sw.strikesNow", { n: Math.min(n, 3) });
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |     \|\| ' Leave the buyer a review.'\n |     \|\| ''\n
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |     v_review_asks := public.declutter_review_reminders(); |     v_review_asks := 0;
 * @mutate supabase/migrations/20261209150000_declutter_review_asks_and_block_ends_waiting_sales.sql | CREATE TRIGGER trg_declutter_end_waiting_sales_across_block | CREATE TRIGGER trg_declutter_end_waiting_sales_across_block_off
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |         IF public.declutter_end_line_across_block(r.id) THEN |         IF false THEN
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |       ELSIF v_line.swap_id IS NULL AND EXISTS (SELECT 1 FROM public.user_blocks b |       ELSIF EXISTS (SELECT 1 FROM public.user_blocks b
 * @mutate supabase/migrations/20261209150000_declutter_review_asks_and_block_ends_waiting_sales.sql | CASE WHEN r.side = 'buyer' THEN 'the seller' ELSE 'the buyer' END); | 'A neighbor');
 * @mutate supabase/functions/_shared/noticeEs.ts | .replace(/\ba el (comprador\|vendedor)\b/g, "al $1") | .replace(/\ba el (comprador\|vendedor)\b/g, "a el $1")
 * @mutate src/components/BlockUserDialog.tsx |                 <BlockBuyerWaitingSales rows={waitingSales} /> | {null}
 * @mutate src/components/BlockUserDialog.tsx |                 <BlockSellerWaitingNotice rows={waitingSales} otherName={blockedUserName} />\n                <ul | <ul
 * @mutate src/components/declutter/BlockWaitingSales.tsx |     <div role="alert" data-block-cost-notice="" data-block-waiting-notice="" | <div data-block-waiting-notice=""
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql | Leave them a review.', public.declutter_order_items_named(o.id)),\n      -- CHANGED (Q4-34 DEC-496 review): the giver's link opens this order's review sheet, as the buyer's does.\n      format('/declutter?tab=selling&order=%s&review=1', o.id), o.buyer_id); | Leave them a review.', public.declutter_order_items_named(o.id)),\n      '/declutter?tab=selling', o.buyer_id);
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |     -- CHANGED (Q4-34 DEC-496 review): the seller's link opens this order's review sheet, as the buyer's does.\n    format('/declutter?tab=selling&order=%s&review=1', o.id), o.buyer_id); |     '/declutter?tab=selling', o.buyer_id);
 * @mutate supabase/migrations/20261210200527_q4_34_block_preview_free_and_seller_review_links.sql | END, (c.price_cents = 0) | END, false
 * @mutate src/components/declutter/BlockWaitingSales.tsx | {t(r.is_free ? "dcr.block.sellerWaitingFree" : "dcr.block.sellerWaiting", | {t("dcr.block.sellerWaiting",
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { effectiveDefs, migrationFiles } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const state = vi.hoisted(() => ({
  refundSwitch: true,
  handedAt: null as string | null,
  reviewed: false as boolean,
  both: false as boolean,
  canAsk: true,
  windowEnds: null as string | null,
  strikes: 0,
  ends: [] as string[],
}));
const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));
vi.mock("@/components/UserAvatar", () => ({ default: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => state.refundSwitch }));
vi.mock("@/components/declutter/useOrderOtherPerson", () => ({
  useOrderOtherPerson: () => ({ otherId: "u2", name: "Lexi L.", avatarUrl: null, first: "Lexi", who: "Lexi" }),
}));
vi.mock("@/lib/declutter/handover", () => ({
  leaveReview: vi.fn(async () => ({ id: "r1", tagsDropped: false })),
  fetchIReviewed: async () => state.reviewed,
  fetchBothReviewed: async () => state.both,
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "handed_over", side: "buyer", confirmed_at: state.handedAt,
    set_out_at: null, set_out_photo_path: null, picked_up_at: null }),
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async (orderId: string) => ({ order_id: orderId, side: "buyer", handed_over: true, full_refund_cents: 2000,
    can_ask: state.canAsk, window_ends_at: state.windowEnds, request: null }),
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyActiveStrikes: async () => state.strikes,
  fetchMyActiveStrikeEnds: async () => state.ends,
  fetchMyActiveStrikeReasons: async () => state.ends.map((e) => ({ reason: "missed_checkout", expires_at: e })),
  fetchMyCart: async () => [],
  fetchMyOffers: async () => [],
}));

import { DeclutterReviewForm } from "@/components/declutter/DeclutterReviewForm";
import { StrikeCount } from "@/components/declutter/DeclutterTabHeads";
import { MemoryRouter } from "react-router-dom";
import { declutterReopensOn } from "@/lib/declutter/strikes";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { useAskRefundListener } from "@/lib/declutter/askRefundEvent";
import { pickupsLabel } from "@/lib/declutter/api";
import { reviewTagLabel, topReviewTags } from "@/lib/declutter/reviewTags";
import { BlockUserDialog } from "@/components/BlockUserDialog";
import { supabase } from "@/integrations/supabase/client";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const HOUR = 3600_000;
const DAY = 24 * HOUR;

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // FTUD-326: the strike card links Help (a router Link), so everything renders inside a router.
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}
const sheet = () => document.querySelector("[data-review-sheet]") as HTMLElement | null;

beforeEach(() => {
  state.refundSwitch = true;
  state.handedAt = new Date(Date.now() - HOUR).toISOString();
  state.reviewed = false;
  state.both = false;
  state.canAsk = true;
  state.windowEnds = new Date(Date.now() + 23 * HOUR).toISOString();
  state.strikes = 0;
  state.ends = [];
  toastFn.mockClear();
  localStorage.clear();
  window.history.replaceState(null, "", "/declutter");
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("Q4-34 SQL (newest definitions)", () => {
  it("DEC-497: declutter_leave_review closes 14 days after the handover", () => {
    const b = body("declutter_leave_review");
    expect(b.length).toBeGreaterThan(1500);
    expect(b).toContain("IF o.handed_over_at IS NOT NULL AND o.handed_over_at <= now() - interval '14 days' THEN RAISE EXCEPTION 'review_window_closed'");
    // The window closes exactly when declutter_visible_reviews makes the first review public.
    expect(body("declutter_visible_reviews")).toContain("o.handed_over_at <= now() - interval '14 days'");
  });

  it("DEC-498: the review list, the star rating, /u and leave_review leave out what the rating leaves out", () => {
    const refund = "rr.status = 'agreed' AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)";
    const list = body("declutter_visible_reviews");
    for (const clause of ["AND r.is_seed IS NOT TRUE", "AND o.is_seed IS NOT TRUE", "AND NOT public.is_test_member(r.reviewer_id)",
      "AND NOT public.is_test_member(r.reviewee_id)", "AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)",
      "AND o.status = 'handed_over'", refund]) expect(list, clause).toContain(clause);
    expect(body("get_public_profile_stats")).toContain(refund);
    expect(body("public_profile_by_handle")).toContain(refund);
    expect(body("declutter_leave_review")).toContain("RAISE EXCEPTION 'sale_refunded'");
  });

  it("DEC-499: N sold and the on-time badge skip test data, self-sales and full refunds", () => {
    for (const fn of ["declutter_seller_sold_count", "declutter_seller_on_time_handovers", "public_profile_by_handle"]) {
      const b = body(fn);
      for (const clause of ["AND o.is_seed IS NOT TRUE", "AND o.buyer_id IS NOT NULL", "AND NOT public.is_test_member(o.buyer_id)",
        "AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)",
        "rr.status = 'agreed' AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)"]) expect(b, `${fn}: ${clause}`).toContain(clause);
    }
    // Owner 11-07: a free handover still counts toward the on-time badge.
    expect(body("declutter_seller_on_time_handovers")).not.toContain("price_cents > 0");
  });

  it("DEC-496 FTU-0426: a new review tells the person it is about", () => {
    const b = body("declutter_review_notify_reviewee");
    expect(b).toContain("'You have a new review'");
    expect(b).toContain("It shows once you review them too, or 14 days after the handover.");
    expect(b).toContain("format('/declutter?tab=%s&order=%s&review=1'");
    expect(b).toContain("public.declutter_names_hidden(NEW.reviewer_id, NEW.reviewee_id)");
    const trigs = migrationFiles("supabase/migrations").map((f) => blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8")).replace(/\s+/g, " "))
      .filter((s) => s.includes("CREATE TRIGGER trg_declutter_reviews_notify_reviewee"));
    const trig = trigs[trigs.length - 1] ?? "";
    expect(trig).toContain("CREATE TRIGGER trg_declutter_reviews_notify_reviewee AFTER INSERT ON public.declutter_reviews FOR EACH ROW EXECUTE FUNCTION public.declutter_review_notify_reviewee();");
  });

  it("DEC-496 FTU-0426: both notices read in Spanish", () => {
    expect(noticeInSpanish('Bea B. reviewed you for "Oak desk". It shows once you review them too, or 14 days after the handover.'))
      .toBe('Bea B. le dejó una reseña por "Oak desk". Se muestra cuando usted también le deje una, o 14 días después de la entrega.');
    expect(noticeInSpanish('Bea B. reviewed you for "Oak desk". You both left a review, so both are up now.'))
      .toBe('Bea B. le dejó una reseña por "Oak desk". Los dos dejaron una reseña, así que las dos ya se ven.');
    expect(noticeInSpanish("New review from Bea B.")).toBe("Nueva reseña de Bea B.");
  });

  it("DEC-505: declutter_both_reviewed says yes only once the caller's own review and the other side's are both in", () => {
    const b = body("declutter_both_reviewed");
    expect(b).toMatch(/BEGIN IF p_order_id IS NULL THEN RETURN false; END IF;/);
    expect(b).toMatch(/r\.reviewer_side = v_side AND r\.removed_at IS NULL\) AND EXISTS \(SELECT 1 FROM public\.declutter_reviews r WHERE r\.order_id = p_order_id AND r\.reviewer_side <> v_side\)/);
    expect(b).not.toMatch(/\bOR EXISTS\b/);
  });

  it("DEC-497 DEC-498: both refusals have plain words", () => {
    expect(DECLUTTER_ERROR_COPY.review_window_closed).toBe("Reviews close 14 days after the handover.");
    expect(DECLUTTER_ERROR_COPY.sale_refunded).toBe("This sale was refunded in full, so it can't be reviewed.");
  });
});

describe("Q4-34 review sheet", () => {
  it("FTU-0822 FTU-1157: while the 24 hours to check run, Leave a review is the quiet button, refund switch on", async () => {
    wrap(<DeclutterReviewForm orderId="o1" side="buyer" userId="me" refundPanel />);
    const b = await screen.findByRole("button", { name: "Leave a review" });
    await waitFor(() => expect(b.className).toContain("border-foreground/70"));
    fireEvent.click(b);
    expect(await screen.findByText(/Still checking it\? You can ask for a refund until .+, even after a review\./)).toBeTruthy();
  });

  it("FTU-0822: once the 24 hours are over it is the main button again", async () => {
    state.handedAt = new Date(Date.now() - 2 * DAY).toISOString();
    state.canAsk = false;
    wrap(<DeclutterReviewForm orderId="o1" side="buyer" userId="me" refundPanel />);
    const b = await screen.findByRole("button", { name: "Leave a review" });
    await waitFor(() => expect(document.querySelector("[data-review-open]")).toBeTruthy());
    expect(b.className).not.toContain("border-foreground/70");
  });

  it("DEC-504: at 1 or 2 stars the sheet points to the refund first, and the button opens the card's ask", async () => {
    const asked = vi.fn();
    function Card() { useAskRefundListener("o1", asked); return null; }
    wrap(<><Card /><DeclutterReviewForm orderId="o1" side="buyer" userId="me" refundPanel /></>);
    fireEvent.click(await screen.findByRole("button", { name: "Leave a review" }));
    fireEvent.click(await screen.findByRole("radio", { name: /^2/ }));
    expect(await screen.findByText(/Something wrong with it\? You can ask Lexi for a refund until .+\. Do that first\. You can still review after\./)).toBeTruthy();
    // The sheet is open before the tap and closed by it (synchronously: a waitFor for "gone" would pass on its first poll).
    expect(sheet()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ask for a refund" }));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(sheet()).toBeNull();
  });

  it("DEC-504: a seller, or 4 stars, gets no refund push", async () => {
    wrap(<DeclutterReviewForm orderId="o1" side="buyer" userId="me" refundPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave a review" }));
    fireEvent.click(await screen.findByRole("radio", { name: /^4/ }));
    expect(screen.queryByRole("button", { name: "Ask for a refund" })).toBeNull();
  });

  it("DEC-505: the stars say what they mean, Send says why, and the sheet says it can't change and when it shows", async () => {
    state.handedAt = "2026-12-01T18:00:00Z";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T18:00:00Z"));
    try {
      wrap(<DeclutterReviewForm orderId="o1" side="seller" userId="me" />);
      fireEvent.click(await screen.findByRole("button", { name: "Leave a review" }));
      expect(await screen.findByText("Tap a star. 1 is poor, 5 is great.")).toBeTruthy();
      expect(await screen.findByText("Once you send it, you can't change it. It shows on Lexi's profile when they review you too, or on Tue, Dec 15.")).toBeTruthy();
      const send = screen.getByRole("button", { name: "Send review" });
      expect((send as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(send);
      expect(toastFn).toHaveBeenCalledWith("Tap a star first.");
      fireEvent.click(screen.getByRole("radio", { name: /^3/ }));
      expect(screen.getByText("OK")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("DEC-505: once sent it says the day it shows, and after that day that it is up", async () => {
    state.reviewed = true;
    state.handedAt = new Date(Date.now() - 3 * DAY).toISOString();
    const { unmount } = wrap(<DeclutterReviewForm orderId="o1" side="buyer" userId="me" />);
    expect(await screen.findByText(/^Review sent\. It shows on .+, or sooner if Lexi reviews you too\.$/)).toBeTruthy();
    unmount();
    localStorage.clear();
    state.handedAt = new Date(Date.now() - 15 * DAY).toISOString();
    wrap(<DeclutterReviewForm orderId="o2" side="buyer" userId="me" />);
    expect(await screen.findByText("Your review is up.")).toBeTruthy();
  });

  it("DEC-505: once the other side has reviewed too, it says the review is up, with no later day", async () => {
    state.reviewed = true;
    state.both = true;
    state.handedAt = new Date(Date.now() - 3 * DAY).toISOString();
    wrap(<DeclutterReviewForm orderId="o1" side="buyer" userId="me" />);
    expect(await screen.findByText("Your review is up.")).toBeTruthy();
    expect(screen.queryByText(/It shows on/)).toBeNull();
    expect(screen.queryByText(/or sooner if/)).toBeNull();
  });

  it("DEC-505: the device's own mark (no server read of mine) still learns both are in", async () => {
    localStorage.clear();
    state.both = true;
    state.handedAt = new Date(Date.now() - 3 * DAY).toISOString();
    const { rememberReviewed } = await import("@/components/declutter/useFoldableSales");
    rememberReviewed("o3", "seller");
    wrap(<DeclutterReviewForm orderId="o3" side="seller" userId="me" />);
    expect(await screen.findByText("Your review is up.")).toBeTruthy();
  });

  it("DEC-497: after 14 days the card stops offering a review and says why", async () => {
    state.handedAt = new Date(Date.now() - 15 * DAY).toISOString();
    wrap(<DeclutterReviewForm orderId="o1" side="seller" userId="me" />);
    expect(await screen.findByText("Reviews close 14 days after the handover.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave a review" })).toBeNull();
  });

  it("DEC-496: the new-review notice's link opens the seller's own review sheet", async () => {
    window.history.replaceState(null, "", "/declutter?tab=selling&order=o1&review=1");
    wrap(<DeclutterReviewForm orderId="o1" side="seller" userId="me" />);
    await waitFor(() => expect(sheet()).toBeTruthy());
    expect(screen.getByText("How was selling to Lexi?")).toBeTruthy();
  });

  it("DEC-503: the sheet, the tags and the pickups read in Spanish", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    try {
      await act(async () => { setLang("es"); await ensureLangLoaded(); });
      state.handedAt = new Date(Date.now() - 2 * DAY).toISOString();
      wrap(<DeclutterReviewForm orderId="o1" side="buyer" userId="me" />);
      fireEvent.click(await screen.findByRole("button", { name: "Dejar una reseña" }));
      expect(await screen.findByText("¿Cómo le fue comprándole a Lexi?")).toBeTruthy();
      expect(screen.getByText("Toque una estrella. 1 es malo, 5 es excelente.")).toBeTruthy();
      expect(screen.getByText("Como se describía")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Enviar reseña" })).toBeTruthy();
      expect(reviewTagLabel("paid_fast")).toBe("Pagó rápido");
      expect(topReviewTags([["friendly"], ["friendly", "on_time"]]).map((x) => x.label)).toEqual(["Amable", "Llegó a tiempo"]);
      expect(pickupsLabel(12)).toBe("12 entregas");
      expect(pickupsLabel(1)).toBe("1 entrega");
      // DEC-506: the strike day is in the app's language, not the device's.
      state.strikes = 3;
      state.ends = ["2027-01-10T12:00:00Z", "2027-02-10T12:00:00Z", "2027-03-10T12:00:00Z"];
      wrap(<StrikeCount userId="me" />);
      expect(await screen.findByText(/^Declutter se vuelve a abrir para usted el 10 ene 2027,/)).toBeTruthy();
    } finally {
      __resetLangForTests();
    }
    expect(pickupsLabel(12)).toBe("12 handovers");
    expect(reviewTagLabel("paid_fast")).toBe("Paid fast");
  });
});

describe("Q4-34 strike notice", () => {
  it("DEC-506: the day Declutter opens again is the end date at index n-3, soonest first", () => {
    expect(declutterReopensOn(["2027-01-01", "2027-02-01"])).toBeNull();
    expect(declutterReopensOn(["2027-01-01", "2027-02-01", "2027-03-01"])).toBe("2027-01-01");
    expect(declutterReopensOn(["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01"])).toBe("2027-02-01");
  });

  it("DEC-506: with 4 strikes the title says 4 and the notice gives the day it opens again", async () => {
    state.strikes = 4;
    state.ends = ["2027-01-10T12:00:00Z", "2027-02-10T12:00:00Z", "2027-03-10T12:00:00Z", "2027-04-10T12:00:00Z"];
    wrap(<StrikeCount userId="me" />);
    expect(await screen.findByText("You have 4 Declutter strikes.")).toBeTruthy();
    expect(screen.queryByText(/4 of 3/)).toBeNull();
    expect(await screen.findByText(/Declutter opens again for you on Feb 10, 2027, when you're back under 3 strikes\./)).toBeTruthy();
    expect(screen.queryByText(/until one of them goes away/)).toBeNull();
  });

  it("DEC-506: at exactly 3 it still says 3 of 3, with the day", async () => {
    state.strikes = 3;
    state.ends = ["2027-01-10T12:00:00Z", "2027-02-10T12:00:00Z", "2027-03-10T12:00:00Z"];
    wrap(<StrikeCount userId="me" />);
    expect(await screen.findByText("You have 3 of 3 Declutter strikes.")).toBeTruthy();
    expect(await screen.findByText(/Declutter opens again for you on Jan 10, 2027/)).toBeTruthy();
  });
});

describe("Q4-34 part 2: the seller is asked for a review, and a block ends a waiting sale", () => {
  // The trigger lives next to the newest definition of its function (read from there, not a pinned file name).
  const NEWMIG = `supabase/migrations/${defs.get("declutter_end_waiting_sales_across_block")?.file ?? "missing"}`;

  it("DEC-496 FTU-0426: the seller's Handover done asks for a review (paid and free), and the money lines stay", () => {
    const now = body("declutter_complete_handover");
    // Q4-64 DEC-286 restated it (payout words say You › Money), then FTU-1456 for its words only.
    expect(defs.get("declutter_complete_handover")?.file ?? "").toContain("20261222070202");
    // Q4-54's review link on the buyer's notices survives the restatement.
    expect(now).toContain("format('/declutter?tab=buying&order=%s&review=1', o.id), o.seller_id);");
    expect(now).toContain("It has a new home. Leave them a review.");
    // DEC-496 review: both seller-side asks open this order's review sheet, like the buyer's notice and the day-7 ask.
    expect(now).toContain("END || ' Leave the buyer a review.' , format('/declutter?tab=selling&order=%s&review=1', o.id), o.buyer_id);");
    expect(now).toContain("Leave them a review.', public.declutter_order_items_named(o.id)), format('/declutter?tab=selling&order=%s&review=1', o.id), o.buyer_id);");
    expect(now).not.toContain("review.' , '/declutter?tab=selling', o.buyer_id);");
    // The money lines it restates are unchanged (the payout row is proved in q434ReviewAsksAndBlockSales.pglite.mjs).
    expect(now).toContain("v_debt := public.declutter_consume_fee_debt(o.seller_id, 'declutter_order_' || o.id::text, o.items_cents + v_rate - v_share);");
    expect(now).toContain("VALUES (o.id, o.seller_id, o.items_cents, v_rate, v_share, v_debt, o.items_cents + v_rate - v_share - v_debt,");
  });

  it("DEC-496 FTU-0426: the deadline sweep sends one review ask 7 days after the handover to a side that hasn't reviewed", () => {
    expect(body("declutter_deadline_sweep")).toContain("v_review_asks := public.declutter_review_reminders(); EXCEPTION WHEN OTHERS THEN");
    const r = body("declutter_review_reminders");
    for (const clause of ["o.handed_over_at <= now() - interval '7 days'", "o.handed_over_at > now() - interval '14 days'",
      "NOT EXISTS (SELECT 1 FROM public.declutter_reviews rv WHERE rv.order_id = o.id AND rv.reviewer_side = s.side)",
      "NOT public.is_test_member(o.buyer_id)", "NOT public.declutter_names_hidden(o.buyer_id, o.seller_id)",
      "rf.refund_cents >= public.declutter_full_refund_cents(o.id)", "'How did the handover go?'",
      "format('/declutter?tab=%s&order=%s&review=1'"]) expect(r, clause).toContain(clause);
    expect(noticeInSpanish('Leave Bea B. a review for "Oak desk". Reviews close 14 days after the handover.'))
      .toBe('Déjele una reseña a Bea B. por "Oak desk". Las reseñas se cierran 14 días después de la entrega.');
    expect(noticeInSpanish("How did the handover go?")).toBe("¿Cómo le fue con la entrega?");
    expect(noticeInSpanish('The handover of "Oak desk" is done. $5.00 is on its way to your payout account. Leave the buyer a review.'))
      .toBe('La entrega de "Oak desk" está hecha. $5.00 va en camino a su cuenta de pagos. Déjele una reseña al comprador.');
    expect(noticeInSpanish('Thank you for giving away "Lamp". It has a new home. Leave them a review.'))
      .toBe('Gracias por regalar "Lamp". Ya tiene un nuevo hogar. Déjele una reseña.');
  });

  it("DEC-501: a block ends the waiting sales between the two at once, and a buyer who blocked gets no missed_checkout strike", () => {
    const sql = blankSqlComments(readFileSync(NEWMIG, "utf8")).replace(/\s+/g, " ");
    expect(sql).toContain("CREATE TRIGGER trg_declutter_end_waiting_sales_across_block AFTER INSERT ON public.user_blocks FOR EACH ROW EXECUTE FUNCTION public.declutter_end_waiting_sales_across_block();");
    const end = body("declutter_end_line_across_block");
    expect(end).toMatch(/^CREATE OR REPLACE FUNCTION public\.declutter_end_line_across_block\(p_line_id uuid\) RETURNS boolean .* BEGIN IF p_line_id IS NULL THEN RETURN false; END IF;/);
    expect(end).toContain("close_reason = 'seller_blocked'");
    expect(end).toContain("public.declutter_give_strike(l.seller_id, 'seller', 'cancelled_after_offers'");
    expect(end).toContain("SET status = 'removed'");
    expect(end).not.toContain("missed_checkout");
    const sweep = body("declutter_deadline_sweep");
    const buyerBlocked = sweep.indexOf("WHERE b.blocker_id = v_line.buyer_id AND b.blocked_id = v_line.seller_id) THEN IF public.declutter_end_line_across_block(r.id) THEN");
    expect(buyerBlocked).toBeGreaterThan(0);
    expect(buyerBlocked).toBeLessThan(sweep.indexOf("'missed_checkout', v_line.item_id"));
    const prev = body("declutter_block_preview");
    expect(prev).toContain("RAISE EXCEPTION 'not_authenticated'");
    expect(prev).toContain("((c.buyer_id = v_uid AND c.seller_id = p_other) OR (c.buyer_id = p_other AND c.seller_id = v_uid))");
    // DEC-501 review: a free claim is marked so the sheet never says the claimer still has to pay.
    expect(prev).toContain("RETURNS TABLE (title text, my_side text, is_free boolean)");
    expect(prev).toContain("THEN 'seller' ELSE 'buyer' END, (c.price_cents = 0)");
  });

  it("DEC-501 review: a trade line where the buyer blocked the seller is not taken by the block branch; it falls to the $0 / end_swap branch", () => {
    const sweep = body("declutter_deadline_sweep");
    const branch = sweep.indexOf("ELSIF v_line.swap_id IS NULL AND EXISTS (SELECT 1 FROM public.user_blocks b WHERE b.blocker_id = v_line.buyer_id AND b.blocked_id = v_line.seller_id) THEN IF public.declutter_end_line_across_block(r.id) THEN");
    expect(branch).toBeGreaterThan(0);
    const swapEnd = sweep.indexOf("IF v_line.swap_id IS NOT NULL THEN PERFORM public.declutter_end_swap(v_line.swap_id, NULL);");
    expect(swapEnd).toBeGreaterThan(branch);
    // Behaviour (missed, item back up, declutter_end_swap called): q434ReviewAsksAndBlockSales.pglite.mjs.
  });

  it("DEC-496 review: the day-7 ask with no name on file says 'the seller' or 'the buyer', in English and Spanish", () => {
    expect(body("declutter_review_reminders"))
      .toContain("WHERE p.user_id = CASE WHEN r.side = 'buyer' THEN r.seller_id ELSE r.buyer_id END), CASE WHEN r.side = 'buyer' THEN 'the seller' ELSE 'the buyer' END);");
    expect(noticeInSpanish('Leave the seller a review for "Oak desk". Reviews close 14 days after the handover.'))
      .toBe('Déjele una reseña al vendedor por "Oak desk". Las reseñas se cierran 14 días después de la entrega.');
    expect(noticeInSpanish('Leave the buyer a review for "Oak desk". Reviews close 14 days after the handover.'))
      .toBe('Déjele una reseña al comprador por "Oak desk". Las reseñas se cierran 14 días después de la entrega.');
  });

  it("DEC-501: the block sheet says what the block does to each waiting sale, in English and Spanish", async () => {
    // Typed loosely: the spy of the typed rpc overload set trips TS2589 (instantiation too deep) when stored.
    const rpc = vi.spyOn(supabase as unknown as { rpc: (fn: string, args?: unknown) => unknown }, "rpc").mockImplementation(((fn: string) =>
      Promise.resolve(fn === "declutter_block_preview"
        ? { data: [{ title: "Oak desk", my_side: "seller" }, { title: "Lamp", my_side: "buyer" }], error: null }
        : { data: null, error: null })) as (fn: string, args?: unknown) => unknown);
    vi.spyOn(supabase.auth, "getUser").mockResolvedValue({ data: { user: null }, error: null } as unknown as Awaited<ReturnType<typeof supabase.auth.getUser>>);
    render(<BlockUserDialog open onClose={() => {}} blockedUserId="u2" blockedUserName="Lexi L." />);
    const seller = await screen.findByText('"Oak desk" is waiting for Lexi L. to pay. Blocking cancels that sale, and it counts as a Declutter strike for you.');
    // DEC-501 review: the seller's strike line is in the amber alert at the top of the sheet, ahead of the bullets.
    const notice = seller.closest("[data-block-cost-notice]") as HTMLElement | null;
    expect(notice).not.toBeNull();
    expect(notice!.getAttribute("role")).toBe("alert");
    expect(seller.closest("ul")).toBeNull();
    const list = document.querySelector("[data-block-declutter]")!.closest("ul")!;
    expect(notice!.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The buyer's line costs nothing, so it stays a bullet and is not in the alert.
    const buyer = screen.getByText('"Lamp" comes out of your cart. No strike.');
    expect(buyer.tagName).toBe("LI");
    expect(buyer.closest("[data-block-cost-notice]")).toBeNull();
    expect(rpc).toHaveBeenCalledWith("declutter_block_preview", { p_other: "u2" });
    const { esDeclReview } = await import("@/lib/i18n/esDeclReview");
    expect(esDeclReview["dcr.block.sellerWaiting"]).toBe('"{title}" está esperando a que {name} pague. Bloquear cancela esa venta y cuenta como una falta de Declutter para usted.');
    expect(esDeclReview["dcr.block.buyerWaiting"]).toBe('"{title}" sale de su carrito. Sin penalización.');
    vi.restoreAllMocks();
  });

  it("DEC-501 review: a giver blocking someone who claimed a free item is told it waits to be picked up, not paid for", async () => {
    vi.spyOn(supabase as unknown as { rpc: (fn: string, args?: unknown) => unknown }, "rpc").mockImplementation(((fn: string) =>
      Promise.resolve(fn === "declutter_block_preview"
        ? { data: [{ title: "Lamp", my_side: "seller", is_free: true }, { title: "Oak desk", my_side: "seller", is_free: false }], error: null }
        : { data: null, error: null })) as (fn: string, args?: unknown) => unknown);
    vi.spyOn(supabase.auth, "getUser").mockResolvedValue({ data: { user: null }, error: null } as unknown as Awaited<ReturnType<typeof supabase.auth.getUser>>);
    render(<BlockUserDialog open onClose={() => {}} blockedUserId="u2" blockedUserName="Lexi L." />);
    const free = await screen.findByText('"Lamp" is waiting for Lexi L. to pick it up. Blocking cancels it, and it counts as a Declutter strike for you.');
    expect(free.closest("[data-block-cost-notice]")).not.toBeNull();
    // The paid line keeps the sale words; the free one never says "to pay" or "sale".
    expect(screen.getByText('"Oak desk" is waiting for Lexi L. to pay. Blocking cancels that sale, and it counts as a Declutter strike for you.')).toBeTruthy();
    expect(screen.queryByText(/"Lamp" is waiting for Lexi L\. to pay/)).toBeNull();
    const { esDeclReview } = await import("@/lib/i18n/esDeclReview");
    expect(esDeclReview["dcr.block.sellerWaitingFree"]).toBe('"{title}" está esperando a que {name} lo recoja. Bloquear lo cancela y cuenta como una falta de Declutter para usted.');
    vi.restoreAllMocks();
  });
});
