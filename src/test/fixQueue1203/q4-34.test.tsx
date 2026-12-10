/**
 * Fix queue 1203, packet Q4-34 (Declutter reviews, seller badges, strikes).
 *
 * SQL (20261208040000_declutter_reviews_badges_close_and_notify.sql) reads the EFFECTIVE definition of each function
 * (newest CREATE, comments blanked). Behaviour in real Postgres: src/test/pglite/q434DeclutterReviewsBadges.pglite.mjs
 * (16 FAIL with NEW_MIGRATION=skip, ALL PASS with the migration applied 3x).
 * The review sheet (DeclutterReviewForm) and the strike notice (DeclutterTabHeads) render for real with their reads
 * stood in for.
 *
 * @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql | IF o.handed_over_at IS NOT NULL AND o.handed_over_at <= now() - interval '14 days' THEN | IF false THEN
 * @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql |      AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)\n     AND o.status = 'handed_over' |      AND o.status = 'handed_over'
 * @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql | CREATE TRIGGER trg_declutter_reviews_notify_reviewee | CREATE TRIGGER trg_declutter_reviews_notify_reviewee_off
 * @mutate src/components/declutter/DeclutterReviewForm.tsx |   const checkEnds = useBuyerCheckWindow(orderId, side === "buyer"); |   const checkEnds = useBuyerCheckWindow(orderId, side === "buyer" && !refundSwitch);
 * @mutate src/components/declutter/DeclutterReviewForm.tsx |     if (stars === 0) { toast(t("dcr.tapFirst")); return; } |     if (stars === 0) return;
 * @mutate src/components/declutter/DeclutterReviewForm.tsx |   const low = stars > 0 && stars <= 2; |   const low = false;
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |   const title = n > 3 ? t("dsl.strike.many", { n }) : t("dsl.sw.strikesNow", { n }); |   const title = t("dsl.sw.strikesNow", { n: Math.min(n, 3) });
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { readdirSync } from "../helpers/trackedFiles";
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
import { declutterReopensOn } from "@/lib/declutter/strikes";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { useAskRefundListener } from "@/lib/declutter/askRefundEvent";
import { pickupsLabel } from "@/lib/declutter/api";
import { reviewTagLabel, topReviewTags } from "@/lib/declutter/reviewTags";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const HOUR = 3600_000;
const DAY = 24 * HOUR;

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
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
    // The newest migration that creates the trigger (not one file by name: the file's other functions move on, DEC-207).
    const trig = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
      .map((f) => blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8")).replace(/\s+/g, " "))
      .filter((sql) => sql.includes("CREATE TRIGGER trg_declutter_reviews_notify_reviewee ")).at(-1) ?? "";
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
      expect(pickupsLabel(12)).toBe("12 recogidas");
      expect(pickupsLabel(1)).toBe("1 recogida");
      // DEC-506: the strike day is in the app's language, not the device's.
      state.strikes = 3;
      state.ends = ["2027-01-10T12:00:00Z", "2027-02-10T12:00:00Z", "2027-03-10T12:00:00Z"];
      wrap(<StrikeCount userId="me" />);
      expect(await screen.findByText(/^Declutter se vuelve a abrir para usted el 10 ene 2027,/)).toBeTruthy();
    } finally {
      __resetLangForTests();
    }
    expect(pickupsLabel(12)).toBe("12 pickups");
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
    expect(await screen.findByText("You have 4 strikes.")).toBeTruthy();
    expect(screen.queryByText(/4 of 3/)).toBeNull();
    expect(await screen.findByText(/Declutter opens again for you on Feb 10, 2027, when you're back under 3 strikes\./)).toBeTruthy();
    expect(screen.queryByText(/until one of them goes away/)).toBeNull();
  });

  it("DEC-506: at exactly 3 it still says 3 of 3, with the day", async () => {
    state.strikes = 3;
    state.ends = ["2027-01-10T12:00:00Z", "2027-02-10T12:00:00Z", "2027-03-10T12:00:00Z"];
    wrap(<StrikeCount userId="me" />);
    expect(await screen.findByText("You have 3 of 3 strikes.")).toBeTruthy();
    expect(await screen.findByText(/Declutter opens again for you on Jan 10, 2027/)).toBeTruthy();
  });
});
