/**
 * Fix queue 12-03, packet Q3-20: Money (payments, payouts, gift cards). One test per finding, named by its id.
 *
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |   if (openFailure) return tr("mny.w.heldBank"); |
 * @mutate src/components/profile/earningsTab/payoutsCsv.ts | (what you took home). ${SALES_TAX_NOTE}` | (what you took home). Sales tax is the Helpr's responsibility.`
 * @mutate src/pages/post-job/PaymentStateMark.tsx |       ) : confirmState === "unknown" ? ( |       ) : false ? (
 * @mutate src/pages/post-job/PaymentWhatsNext.tsx |   if (cardHold && !cardHold.scheduled) return t("postJob.ret.nextHoldReleased"); |
 * @mutate src/pages/profile/giftCards/useShowReceivedGifts.ts |   const wanted = params.get("show") === "received" \|\| fromClaim; |   const wanted = params.get("show") === "received";
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |           ) : availableTotal === 0 ? ( |           ) : availableTotal === -1 ? (
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, renderHook, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

let rpcAnswer: { data: unknown; error: unknown } = { data: null, error: null };
let countAnswer: { count: number | null; error: unknown } = { count: null, error: null };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => rpcAnswer,
    from: () => ({ select: () => ({ eq: async () => countAnswer }) }),
  },
}));
const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

import { WalletCard, availableLine } from "@/components/profile/earningsTab/WalletCard";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";
import { buildPayoutsCsv } from "@/components/profile/earningsTab/payoutsCsv";
import { SALES_TAX_NOTE } from "@/lib/taxWords";
import { withSalesComing } from "@/components/profile/earningsTab/salesComing";
import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import { paymentHeading, unknownPaymentBody } from "@/pages/post-job/paymentReturnCopy";
import { PaymentStateMark } from "@/pages/post-job/PaymentStateMark";
import { PaymentWhatsNext, noHireLine, usePostedJobApplicants } from "@/pages/post-job/PaymentWhatsNext";
import { NO_HIRE_REFUND } from "@/lib/refundWords";
import { ReceivedGiftHero, spendableGifts } from "@/pages/profile/giftCards/ReceivedGiftHero";
import { GIFT_RECEIVED_ID, useShowReceivedGifts } from "@/pages/profile/giftCards/useShowReceivedGifts";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { WISH } from "@/content/giftWishList";
import { FUN_WORDS as FUN } from "@/content/giftGuideFun1120";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const base: StripePayoutData = {
  connected: true, payouts_enabled: true, available: [{ amount: 4_000, currency: "usd" }], pending: [], instant_available: [], payouts: [],
};
const wallet = (over: Partial<Parameters<typeof WalletCard>[0]> = {}) =>
  render(<WalletCard stripeData={base} refreshing={false} availableTotal={4_000} pendingTotal={0} onRefresh={() => {}} {...over} />);

beforeEach(() => {
  rpcAnswer = { data: null, error: null };
  countAnswer = { count: null, error: null };
  navigateMock.mockReset();
});

describe("Q3-20", () => {
  it("FTU-1344: an open payout failure shows on Money above the tiles, and the wallet says the money is held, never 'on its own'", () => {
    expect(availableLine(base, new Date(2026, 11, 7), true)).toBe("Held until your bank is fixed");
    expect(availableLine(base, new Date(2026, 11, 7), false)).toMatch(/^goes to your bank on its own/);
    wallet({ openPayoutFailure: true });
    const line = screen.getByTestId("wallet-available-line");
    expect(line.textContent).toBe("Held until your bank is fixed");
    expect(line.getAttribute("style")).toContain("burnt-sienna");
    const tab = src("src/components/profile/EarningsTab.tsx");
    expect(tab).toContain("<PayoutFailedCard onOpenChange={setOpenFailure} />");
    expect(tab).toContain("openPayoutFailure={openFailure}");
    expect(tab.indexOf("<PayoutFailedCard onOpenChange")).toBeLessThan(tab.indexOf("<HomeMoneyTiles"));
    expect(src("src/components/money/PayoutFailedCard.tsx")).toContain("useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);");
    // Its button goes straight to the payout account on Money (EarningsTab scrolls there on focus=bank).
    expect(src("src/components/money/PayoutFailedCard.tsx")).toContain('to="/profile?tab=earnings&focus=bank"');
  });

  it("FTU-1340: the payouts CSV, the earnings CSV and the PDF say one thing about sales tax, the Legal page's", () => {
    const { csv } = buildPayoutsCsv([], 2026);
    expect(csv).toContain(SALES_TAX_NOTE);
    expect(csv).not.toMatch(/Helpr's responsibility/);
    const exp = src("src/components/EarningsExport.tsx");
    expect(exp.match(/\$\{SALES_TAX_NOTE\}/g)?.length).toBe(2);
    expect(exp).not.toMatch(/Parish tax is collected|collects and pays the parish sales tax/);
    expect(SALES_TAX_NOTE).toMatch(/When a job is taxed, Louisiana Helpr collects the sales tax at checkout and sends it to the state/);
    expect(src("src/pages/info/legal/CommunitySection.tsx")).toMatch(/When a job is taxed, Louisiana Helpr collects the sales tax at checkout and sends it to the state/);
  });

  it("FTU-0665: one pending Declutter sale and no jobs reads 'On its way $40.00', not nothing", () => {
    const money: HomeMoney = { coming: null, held: null };
    const sale = { id: "p1", status: "pending", amount_cents: 4_000, attempts: 0, title: "Oak rocking chair", items: ["Oak rocking chair"] } as unknown as SalePayout;
    const out = withSalesComing(money, [sale], false, null, []);
    expect(out.coming?.cents).toBe(4_000);
    expect(out.coming?.hasPayoutAccount).toBe(false);
    expect(out.coming?.sales?.count).toBe(1);
  });

  it("V-292: a payment we can't see is calm: a magnifying glass, 'We're double-checking your payment', no 'reference'", () => {
    expect(paymentHeading("unknown", false)).toBe("We're double-checking your payment");
    const body = unknownPaymentBody("no-reference");
    expect(body).toMatch(/^Your payment may have gone through\./);
    expect(body).toMatch(/Please don't pay again\./);
    expect(body).not.toMatch(/reference/i);
    const { container } = render(<PaymentStateMark isHeld={false} confirmState="unknown" />);
    expect(screen.getByTestId("payment-unknown-mark")).toBeTruthy();
    expect(container.querySelector(".lucide-triangle-alert, .lucide-alert-triangle")).toBeNull();
  });

  it("V-293: with no job in the link the body says to check the job or item, and the buttons say 'A job I posted' / 'Something I bought (Declutter)'", () => {
    expect(unknownPaymentBody("no-reference")).toMatch(/Check the job or item you paid for/);
    const page = src("src/pages/post-job/PaymentSuccess.tsx");
    expect(page).toContain('resolvedJobId ? t("postJob.limit.link")'); // FTU-0300: the nav's name
    expect(page).toContain(': t("postJob.ret.boughtDeclutter")}');
    expect(page).not.toContain("See your Declutter orders");
    const en = readFileSync("src/lib/i18n/enPostJob.ts", "utf8");
    expect(en).toContain('"postJob.ret.jobIPosted": "A job I posted",');
    expect(en).toContain('"postJob.ret.boughtDeclutter": "Something I bought (Declutter)",');
  });

  it("FTU-0282: after paying, a short 'What happens next' with reach, how to pick, and a no-hire line that follows the money", async () => {
    expect(noHireLine({ scheduled: false, amountCents: 4500 })).toBe("Nobody hired? The hold is released and you pay nothing.");
    expect(noHireLine({ scheduled: true, amountCents: 4500 })).toBe("Nobody hired? Your card is never charged.");
    expect(noHireLine(null)).toBe(NO_HIRE_REFUND); // charged: never "you pay nothing"
    rpcAnswer = { data: 7, error: null };
    render(<PaymentWhatsNext jobId="j1" cardHold={null} />);
    expect(screen.getByText("What happens next")).toBeTruthy();
    expect(screen.getByText("We'll let you know as soon as someone applies.")).toBeTruthy();
    expect(screen.getByText(/profile and reviews, and chat before you hire/)).toBeTruthy();
    // (Both counts answer 7 here; src/test/reachNearIsHonest.test.tsx holds the two apart.)
    expect(await screen.findByText("Sent to 7 Helprs so far. Within 30 miles: 7.")).toBeTruthy();
    // GRO-03: the alert goes out across the state (217 told about a New Orleans job, 1 of them within 30 miles).
    expect(document.body.textContent).not.toMatch(/near you/i);
    // Zero applicants: the button says "See your job", not "View applicants".
    countAnswer = { count: 0, error: null };
    const { result } = renderHook(() => usePostedJobApplicants("j1", true));
    await waitFor(() => expect(result.current).toBe(0));
    const page = src("src/pages/post-job/PaymentSuccess.tsx");
    expect(page).toContain('applicants === 0 ? t("postJob.ret.seeYourJob") : wordInLang("pd.b.applicants", "View applicants")');
    expect(page).toContain("{lifecycleStep === 0 && !directOffer && <PaymentWhatsNext jobId={resolvedJobId} cardHold={cardHold} />}");
  });

  it("FTU-0282: reach unknown or 0 says nothing about reach", async () => {
    rpcAnswer = { data: 0, error: null };
    const { container } = render(<PaymentWhatsNext jobId="j1" cardHold={{ scheduled: false, amountCents: 100 }} />);
    await waitFor(() => expect(screen.getByText(/hold is released/)).toBeTruthy());
    expect(container.querySelector("[data-payment-reach]")).toBeNull();
  });

  it("FTU-1342: a recipient sees their gift first with what it is for, and the claim link scrolls to it", () => {
    const row = (over: Partial<GiftCardRow>): GiftCardRow => ({
      id: "g1", donor_id: "d", recipient_id: "me", recipient_email: null, amount: 25, status: "sent", payment_status: "paid",
      message: null, category: null, parish: null, claim_token: null, job_id: null, expires_at: null, created_at: "", redeemed_at: null, ...over,
    });
    const cards = spendableGifts([row({}), row({ id: "g2", status: "redeemed" }), row({ id: "g3", recipient_id: null }), row({ id: "g4", payment_status: "refunded" })], "me");
    expect(cards.map((c) => c.id)).toEqual(["g1"]);
    render(<MemoryRouter><ReceivedGiftHero cards={cards} /></MemoryRouter>);
    expect(screen.getByText("You have $25 to spend on Louisiana Helpr")).toBeTruthy();
    expect(screen.getByText(/hire a local person for a task, or to buy something on Declutter/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hire help with it" }));
    expect(navigateMock).toHaveBeenCalledWith("/post-job?gift_card=g1");
    fireEvent.click(screen.getByRole("button", { name: "Shop Declutter" }));
    expect(navigateMock).toHaveBeenCalledWith("/declutter");
    // The page draws the received block (hero inside) before the send form, under its own heading.
    const page = src("src/pages/profile/GiftCard.tsx");
    expect(page.indexOf("{receivedFirst && receivedSection}")).toBeGreaterThan(-1);
    expect(page.indexOf("{receivedFirst && receivedSection}")).toBeLessThan(page.indexOf("<WhatIsThis />"));
    expect(page).toContain('wordInLang("gc.sendHeading", "Send a gift card")');
    // ?claim= scrolls to the cards once they load.
    const el = document.createElement("div");
    el.id = GIFT_RECEIVED_ID;
    const scroll = vi.fn();
    el.scrollIntoView = scroll;
    document.body.appendChild(el);
    const wrap = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={["/profile?tab=gift_card&claim=tok"]}>{children}</MemoryRouter>;
    const { result } = renderHook(() => useShowReceivedGifts(true), { wrapper: wrap });
    expect(result.current).toBe(true);
    expect(scroll).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it("FTU-0669 FTU-1359: every wallet figure has words, 'Your payout balance', and one line on how the money moves", () => {
    wallet({ availableTotal: 0, pendingTotal: 1_200 });
    expect(screen.getByText("Your payout balance")).toBeTruthy();
    expect(screen.getByTestId("wallet-available-zero").textContent).toBe("ready for your bank · nothing waiting");
    expect(screen.getByText("clearing · then ready for your bank")).toBeTruthy();
    expect(screen.getByText(/^How you get paid: approved job pay first shows under "Heading to your bank" at the top\. 3 days after approval it moves here/)).toBeTruthy();
    // The wallet never says "on its way" (that is the tile's words for money not sent yet).
    const arrival = Date.UTC(2026, 10, 3, 18) / 1000;
    expect(availableLine({ ...base, payouts: [{ id: "po", amount: 1, currency: "usd", status: "in_transit", arrival_date: arrival, method: "standard", created: arrival, description: null }] }))
      .toBe("sent to your bank · arrives Tue, Nov 3");
    expect(readFileSync("src/lib/i18n/esMoneyPages.ts", "utf8")).toContain('"mny.w.howPaid3":');
  });

  it("FTU-1027 FTU-1525: add-from-any-store and the Secret Santa list say what 'our link' is and when the list is sent", () => {
    expect(WISH.anyAmazon).toBe("We'll swap in our Amazon link. It costs you nothing extra and supports Louisiana Helpr.");
    expect(WISH.anyPlain).toMatch(/supports Louisiana Helpr later \(same store, same price\)/);
    expect(WISH.anyShort).toBe("Short links can't be read, so type what it is.");
    expect(WISH.anyAddedLink("Boots")).toBe("Added Boots. We'll swap in a link that supports Louisiana Helpr soon.");
    expect(FUN.revealMyListHelp).toBe("Type what you'd like or paste a link from any store, then tap Send my list to my Santa.");
    for (const s of [WISH.anyAmazon, WISH.anyPlain, WISH.anyShort, WISH.anyAddedLink("x"), FUN.revealMyListHelp]) {
      expect(s).not.toMatch(/our own link|—/);
    }
  });
});
