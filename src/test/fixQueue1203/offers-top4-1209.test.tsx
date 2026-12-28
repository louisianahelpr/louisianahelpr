/**
 * Offers top 4 (owner 12-09 workflow on offers): DEC-079, DEC-077, DEC-415 (Declutter deep audit 12-03) and Q2116
 * (quotes: a paid quote job that cannot hire its quoter).
 *
 * DEC-079: on prod the lowest price equals the price on 237 of 266 live listings, so the server refuses every 10/15/20%
 * offer to savers (below_your_lowest). The sheets now read the lowest price and disable what the server would refuse,
 * and say why when nothing fits. The server's check is unchanged.
 * @mutate src/components/declutter/SaverOffer.tsx |   const allowed = SAVER_OFFER_PERCENTS.filter((p) => saverOfferAllowed(price, p, floor));\n  const [picked, setPct] = useState<number \| null>(null); |   const allowed = SAVER_OFFER_PERCENTS.filter((p) => saverOfferAllowed(price, p, null));\n  const [picked, setPct] = useState<number \| null>(null);
 * @mutate src/components/declutter/SaverOffer.tsx |   return d && typeof d === "object" ? d.floor_price_cents : null; |   return null;
 *
 * DEC-077: a buyer with no card who taps Accept on a seller's offer got only a toast. The card shows the shared card
 * step (Stripe's card page, the same one the item page uses), and the way back opens Accept again.
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |         setNeedCard("ask");\n        return; |         toast.error(declutterErrorMessage(err));\n        return;
 * @mutate src/lib/declutter/afterCard.ts |   if (next?.action === "answer" && next.offerId && UUID.test(next.offerId)) return | if (false) return
 *
 * DEC-415: the poster's Wanted card printed bare item prices for replies and matches.
 * @mutate src/components/declutter/DeclutterWantedViews.tsx | {formatName(r.seller_name === "A neighbor" ? null : r.seller_name, t("decl.neighbor"))}{" · "}{oneItemTotalDollars(r.amount_cents)}{" · "}{replyStatus(r)} | {formatName(r.seller_name === "A neighbor" ? null : r.seller_name, t("decl.neighbor"))}{" · "}{formatPrice(r.amount_cents)}{" · "}{replyStatus(r)}
 * @mutate src/components/declutter/WantedMatchLinks.tsx | · {buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}</span> | · {formatPrice(m.price_cents)}</span>
 *
 * Q2116: behaviour on a database is src/test/pglite/quoteHireFailsRefunds.pglite.mjs (22 PASS applied 3x, measured 2026-12-09;
 * NEW_MIGRATION=skip 15 FAIL; 6 planted mutants each red). This file pins the newest definitions and the pure parts.
 * @mutate supabase/migrations/20261209203135_unhireable_paid_booking_refunds_and_tells_poster.sql |   IF NOT public.job_payment_is_listed(v_pay) THEN\n    RAISE EXCEPTION 'job_not_funded' |   IF false THEN\n    RAISE EXCEPTION 'job_not_funded'
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |     IF v_final AND NEW.status::text = 'open' THEN |     IF false THEN
 * @mutate supabase/functions/_shared/quoteJobPayable.ts |   if (cutoff !== null && cutoff <= nowMs) return QUOTE_START_PASSED; |   if (false) return QUOTE_START_PASSED;
 * @mutate src/lib/quotes/api.ts |     if (jobStatus === "open" && !helperId) return "paid_not_booked"; |     if (false) return "paid_not_booked";
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { join } from "node:path";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  floor: null as number | null,
  offers: [] as unknown[],
  respond: null as null | (() => Promise<unknown>),
  toastError: [] as unknown[],
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: (m: unknown) => state.toastError.push(m) }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: null, name: null, avatarUrl: null, first: null, who: "the seller" }) }));
vi.mock("@/components/declutter/BuyerTotal", () => ({ BuyerTotal: () => null }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchManageState: async () => (state.floor === null ? null : { floor_price_cents: state.floor, drops_stopped: false }),
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => [],
  fetchItemHandovers: async () => [],
  respondOffer: async () => (state.respond ? state.respond() : "accepted"),
  startCardSave: async () => "https://checkout.stripe.test/setup",
  // FTUD-135: the counter card's "You offered $X" read.
  fetchMyLastOfferCents: async () => null,
}));
// FTUD-15: the saver-floor read answers "not deployed" (null), so the sheet reads the stored lowest (fetchManageState above).
vi.mock("@/lib/declutter/sellerTools", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerTools")>()),
  fetchSaverFloors: async () => null,
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async () => undefined }));

import { SaverOfferLine } from "@/components/declutter/SaverOffer";
import { OffersSection } from "@/components/declutter/DeclutterOffersSection";
import { afterCardPath, afterCardReturnState, answerReturnFromState, rememberAfterCard, takeAfterCard } from "@/lib/declutter/afterCard";
import type { DeclutterItem, MyOffer } from "@/lib/declutter/api";
import { bookedJobPayment } from "@/lib/quotes/api";
import { QUOTE_OFFER_CLOSED, QUOTE_START_PASSED, quoteJobPayRefusal } from "../../../supabase/functions/_shared/quoteJobPayable";
import { newestFunction } from "../helpers/parityReaders";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { readSource } from "../helpers/walkSource";

const REPO = join(__dirname, "..", "..", "..");
function wrap(ui: ReactNode, path = "/declutter") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
}
beforeEach(() => { state.floor = null; state.offers = []; state.respond = null; state.toastError = []; });
afterEach(cleanup);

const ITEM = { id: "11111111-1111-4111-8111-111111111111", seller_id: "s1", title: "Oak dresser", status: "live", current_price_cents: 4000, price_cents: 4000 } as unknown as DeclutterItem;

describe("DEC-079: an offer to savers on a listing whose lowest price leaves no room", () => {
  it("lowest = price: every percent is disabled, Send is disabled, and the sheet says why", async () => {
    state.floor = 4000;
    wrap(<SaverOfferLine item={ITEM} saves={3} lastSend={undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Send them an offer" }));
    expect(await screen.findByText(/Your lowest price is \$40, so there's no room for a discount/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-saver-offer-pct]")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
  });

  it("lowest $35: only the percents at or above it are offered, the first allowed one picked", async () => {
    state.floor = 3500; // 10% = $36 fits; 15% = $34 and 20% = $32 are under it
    wrap(<SaverOfferLine item={ITEM} saves={3} lastSend={undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Send them an offer" }));
    await waitFor(() => expect(document.querySelector('[data-saver-offer-pct="20"]')).toBeDisabled());
    expect(document.querySelector('[data-saver-offer-pct="15"]')).toBeDisabled();
    expect(document.querySelector('[data-saver-offer-pct="10"]')).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Send offer" })).not.toBeDisabled();
  });

  it("[control] no lowest price: all three percents are offered", async () => {
    wrap(<SaverOfferLine item={ITEM} saves={3} lastSend={undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Send them an offer" }));
    await screen.findByRole("button", { name: "Send offer" });
    for (const p of [10, 15, 20]) expect(document.querySelector(`[data-saver-offer-pct="${p}"]`)).not.toBeDisabled();
    expect(document.querySelector("[data-saver-offer-no-room]")).toBeNull();
  });
});

const OFFER_ID = "22222222-2222-4222-8222-222222222222";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";
function buyerOffer(): MyOffer {
  return {
    offer_id: OFFER_ID, item_id: ITEM_ID, item_title: "Brass lamp", my_side: "buyer", amount_cents: 2000, awaiting: "buyer",
    status: "open", respond_by: new Date(Date.now() + 40 * 3600_000).toISOString(), counter_count: 1, current_price_cents: 2500,
    floor_price_cents: null, updated_at: "2026-12-09",
  } as MyOffer;
}

describe("DEC-077: Accept on a seller's offer with no saved card", () => {
  it("card_required opens the card step under the offer, not a bare toast", async () => {
    state.offers = [buyerOffer()];
    state.respond = async () => { throw new Error("card_required"); };
    wrap(<OffersSection side="buyer" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(document.querySelector('[data-confirm-sheet="accept-offer"]')).not.toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: "Accept" }).slice(-1)[0]);
    expect(await screen.findByText("To accept, add a card first. It's charged only when you check out.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a card" })).toBeInTheDocument();
    expect(state.toastError).toEqual([]);
  });

  it("Add a card remembers the offer; back from Stripe's page lands on that offer's card with Accept opening again", () => {
    sessionStorage.clear();
    rememberAfterCard(ITEM_ID, "answer", Date.now(), undefined, undefined, OFFER_ID);
    const next = takeAfterCard();
    expect(next).toMatchObject({ itemId: ITEM_ID, action: "answer", offerId: OFFER_ID });
    expect(afterCardPath(ITEM_ID, next!)).toBe(`/declutter?tab=buying&offer=${OFFER_ID}`);
    expect(answerReturnFromState(afterCardReturnState(true, next!))).toBe("saved");
    expect(answerReturnFromState(afterCardReturnState(false, next!))).toBe("cancelled");
    // [control] Buy / Offer still go back to the item.
    expect(afterCardPath(ITEM_ID, { action: "buy" })).toBe(`/declutter/item/${ITEM_ID}`);
  });

  it("[control] any other refusal still says it in a toast", async () => {
    state.offers = [buyerOffer()];
    state.respond = async () => { throw new Error("offer_not_open"); };
    wrap(<OffersSection side="buyer" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(document.querySelector('[data-confirm-sheet="accept-offer"]')).not.toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: "Accept" }).slice(-1)[0]);
    await waitFor(() => expect(state.toastError).toHaveLength(1));
    expect(screen.queryByText(/To accept, add a card first/)).toBeNull();
  });
});

describe("DEC-415: the poster's Wanted card shows the one fee-included price", () => {
  it("replies, the Next line and matches use the buyer price helpers, never a bare formatPrice", () => {
    const src = ["DeclutterWantedViews", "WantedMatchLinks"].map((f) => blankComments(readSource(join(REPO, `src/components/declutter/${f}.tsx`)) ?? "")).join("\n");
    expect(src).toContain("{oneItemTotalDollars(r.amount_cents)}");
    // Q4-97 FTU-1311: the Next line is t("dsl.wv.answerOffer", { price: ... }) now, and a free match reads the reader's "Free".
    expect(src).toContain("price: oneItemTotalDollars(first.amount_cents)");
    expect(src).toContain('{buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}');
    expect(src.match(/formatPrice\(\w+\.(?:amount_cents|price_cents)\)/g) ?? []).toEqual([]);
  });
});

describe("Q2116: a paid quote job that cannot hire its quoter", () => {
  const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
  it("respond_to_direct_offer (newest) refuses a decline on an unpaid offer", () => {
    const d = newestFunction("respond_to_direct_offer");
    expect(d.file).toContain("20261209203135");
    expect(flat(d.body)).toContain("IF NOT public.job_payment_is_listed(v_pay) THEN RAISE EXCEPTION 'job_not_funded' USING ERRCODE = '42501'; END IF;");
  });

  it("quote_job_funded_hires_quoter (newest) cancels a never-hireable paid job for a refund and tells the poster", () => {
    const d = newestFunction("quote_job_funded_hires_quoter");
    // Restated by the owner's 12-09 full-refund change, then for its words only (FTU-1456); each keeps every part below and stamps the refund marker.
    expect(d.file).toContain("20261222070202");
    const b = flat(d.body);
    for (const part of [
      "quote_unhireable_cancelled_at = COALESCE(quote_unhireable_cancelled_at, now()),",
      "you''ll get a full refund.",
      "v_final := v_reason IS NOT NULL;",
      "IF v_final AND NEW.status::text = 'open' THEN",
      "SET status = 'cancelled', cancelled_at = now(),",
      "WHERE id = NEW.id AND status::text = 'open' AND helper_id IS NULL;",
      "'Booking not completed',",
      "v_reason := 'job_date_has_passed';",
    ]) expect(b, part).toContain(part);
  });

  it("create-payment's rule: a quote job is paid only while its offer is pending and its start is ahead", () => {
    // A fixed clock 7 years out (jobDayFixtureTimezone): a December day, Central standard time, that never ages.
    const base = { status: "open", direct_offer_status: "pending", helper_id: null, offered_to_helper_id: "q1", date_needed: "2033-12-20", start_time: "10:00:00" };
    const now = Date.parse("2033-12-10T12:00:00Z");
    expect(quoteJobPayRefusal(base, now)).toBeNull();
    expect(quoteJobPayRefusal({ ...base, direct_offer_status: "declined" }, now)).toBe(QUOTE_OFFER_CLOSED);
    expect(quoteJobPayRefusal({ ...base, status: "cancelled" }, now)).toBe(QUOTE_OFFER_CLOSED);
    expect(quoteJobPayRefusal({ ...base, date_needed: "2033-12-10", start_time: "05:00:00" }, now)).toBe(QUOTE_START_PASSED);
    // No start time: open until the end of that day in Louisiana (job_offer_cutoff).
    expect(quoteJobPayRefusal({ ...base, date_needed: "2033-12-10", start_time: null }, now)).toBeNull();
    expect(quoteJobPayRefusal({ ...base, date_needed: "2033-12-09", start_time: null }, now)).toBe(QUOTE_START_PASSED);
    // [control] a request posted at the poster's own price has no offered Helpr: never refused here.
    expect(quoteJobPayRefusal({ ...base, offered_to_helper_id: null, direct_offer_status: null }, now)).toBeNull();
    const cp = blankComments(readSource(join(REPO, "supabase/functions/create-payment/index.ts")) ?? "");
    expect(cp).toContain("const quotePayRefusal = quoteLinked ? quoteJobPayRefusal(job, Date.now()) : null;");
  });

  it("the quote request screen reads helper_id: paid is not booked until someone is hired", () => {
    expect(bookedJobPayment("escrow", "open", null)).toBe("paid_not_booked");
    expect(bookedJobPayment("escrow", "accepted", "h1")).toBe("paid");
    expect(bookedJobPayment("escrow", "cancelled", null)).toBe("cancelling");
  });
});
