/**
 * Fix queue 12-03, packet Q5-145 (Money: payments, payouts, gift cards; Low findings from the first-time-user audit).
 *
 * @mutate src/lib/giftPriceAlertsApi.ts | !/^https:\/\//.test(i.href) \|\| !i.guide \|\| seen.has(i.href) | !/^https:\/\//.test(i.href) \|\| seen.has(i.href)
 * @mutate src/lib/i18n/enMoneyPages.ts | "mny.ph.canceled": "Cancelled", | "mny.ph.canceled": "Canceled",
 * @mutate src/pages/profile/PayoutHistory.tsx | text: "This payout was cancelled. We'll help you get it sent." | text: "Message support"
 * @mutate src/lib/i18n/enMoneyTiles.ts | "mt.pf.update": "Update payout account", | "mt.pf.update": "Update payout method",
 * @mutate src/pages/profile/GiftCard.tsx |     navigate(`/post-job?gift_card=${creditId}`); |     navigate(`/post-job?budget=10&gift_card=${creditId}`);
 * @mutate src/pages/profile/giftCards/RecipientPicker.tsx | !searching && results.length > 0 && ( | !searching && results.length > 99 && (
 * @mutate src/pages/profile/giftCards/GiftCardPreview.tsx |               Louisiana Helpr\n | Helpr\n
 * @mutate src/pages/profile/giftCards/CreditCard.tsx | {perspective === "received" && isSplitLeftover(credit) && ( | {perspective === "sent" && isSplitLeftover(credit) && (
 * @mutate src/pages/profile/giftCards/giftSplit.ts |   return !!row.parent_credit_id && !row.restored_from_job_id && !row.restored_from_declutter_order_id; |   return !!row.parent_credit_id;
 * @mutate src/pages/profile/giftCards/giftSplit.ts |   const usedCents = cents(parent.amount) - keptFace; |   const usedCents = cents(parent.amount);
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |     : credit.payment_status === "pending" && spendableStatus | : credit.payment_status === "never" && spendableStatus
 * @mutate src/pages/profile/giftCards/useGiftClaimAndReturn.ts |       setWatchSent(true); |       setWatchSent(false);
 * @mutate supabase/functions/_shared/giftPriceAlerts.ts |   const anchor = okGuide && name?.trim() ? `#${pickAnchor(name)}` : ""; |   const anchor = "";
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import "@/lib/i18n/enMoneyPages";
import "@/lib/i18n/enMoneyTiles";
import "@/lib/i18n/enHome";
import "@/lib/i18n/enAccount";
import type { GiftPlan } from "@/content/giftGuideFun1120";
import { pickAnchor as appPickAnchor } from "@/content/giftGuidePickAnchor";
import { ALERT_WORDS, alertItemsFromPlan, pastedLinkCount } from "@/lib/giftPriceAlertsApi";
import { emailLink, pickAnchor as edgePickAnchor } from "../../../supabase/functions/_shared/giftPriceAlerts";
import { payoutNextStep } from "@/pages/profile/PayoutHistory";
import { CreditCard } from "@/pages/profile/giftCards/CreditCard";
import { giftSplitSummary } from "@/pages/profile/giftCards/giftSplit";
import { GiftCardPreview } from "@/pages/profile/giftCards/GiftCardPreview";
import { GIFT_OCCASIONS } from "@/pages/profile/giftCards/giftCardDesigns";
import { RecipientPicker } from "@/pages/profile/giftCards/RecipientPicker";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { SENT_POLL_MS, SENT_POLL_TRIES, useGiftClaimAndReturn } from "@/pages/profile/giftCards/useGiftClaimAndReturn";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const rpcResult = vi.hoisted(() => ({ data: [] as unknown[], error: null as { message: string } | null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(() => Promise.resolve(rpcResult)),
    functions: { invoke: vi.fn() },
  },
}));

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
const enW = en as Record<string, string>;
const esW = es as Record<string, string>;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  toastMock.mockClear();
});

function plan(ideas: GiftPlan["people"][number]["ideas"]): GiftPlan {
  return { people: [{ id: "p1", name: "Mom", ideas }] } as unknown as GiftPlan;
}

function gift(over: Partial<GiftCardRow> = {}): GiftCardRow {
  return {
    id: "gc-1",
    donor_id: "donor-1",
    recipient_id: "me",
    recipient_email: "me@example.com",
    amount: 20,
    status: "sent",
    payment_status: "paid",
    message: null,
    category: null,
    parish: null,
    claim_token: null,
    job_id: null,
    expires_at: null,
    created_at: new Date().toISOString(),
    redeemed_at: null,
    donor: { full_name: "Jane Doe" },
    ...over,
  };
}

describe("Q5-145", () => {
  it("is not vacuous", () => {
    expect(read("src/pages/profile/GiftCard.tsx").length).toBeGreaterThan(20000);
    expect(GIFT_OCCASIONS.length).toBeGreaterThan(4);
  });

  it("FTU-1025: only guide picks are sent for alerts, and pasted links are called out", () => {
    const p = plan([
      { id: "1", name: "Guide pick", bought: false, href: "https://shop.co/a", guide: "her" },
      { id: "2", name: "Pasted", bought: false, href: "https://other.co/b" },
      { id: "3", name: "Typed", bought: false },
    ]);
    expect(alertItemsFromPlan(p)).toEqual([{ href: "https://shop.co/a", name: "Guide pick", guide: "her" }]);
    expect(pastedLinkCount(p)).toBe(1);
    expect(ALERT_WORDS.pastedNotWatched).toBe("Gifts you pasted from other shops aren't watched.");
    const card = read("src/pages/info/giftGuides/fun/PriceAlertsOptIn.tsx");
    expect(card.match(/pasted > 0 && <p[^>]*>\{W\.pastedNotWatched\}/g)?.length).toBe(2);
  });

  it("FTU-0694: payout history spells it Cancelled, like the rest of the money screens", () => {
    expect(enW["mny.ph.canceled"]).toBe("Cancelled");
    expect(enW["mny.s.cancelled"]).toBe("Cancelled");
    expect(read("src/pages/profile/PayoutHistory.tsx")).toContain('case "canceled": return "Cancelled";');
  });

  it("FTU-1386: a cancelled payout's line says what happened; only the button says Message support", () => {
    const next = payoutNextStep({ status: "canceled", arrival_date: 0 });
    expect(next?.step.text).toBe("This payout was cancelled. We'll help you get it sent.");
    expect(next?.step.text).not.toMatch(/message support/i);
    expect(next?.action?.label).toBe("Message support");
    expect(enW["mny.ph.cancelledHelp"]).toBe(next?.step.text);
    expect(esW["mny.ph.cancelledHelp"]).toBeTruthy();
    expect(esW["mny.ph.cancelledHelp"]).not.toBe(next?.step.text);
  });

  it("FTU-0089: the balance is the wallet and where it goes is the payout account, in English and Spanish", () => {
    expect(enW["mt.pf.back"]).toContain("back in your wallet");
    expect(enW["mt.pf.update"]).toBe("Update payout account");
    expect(enW["mt.addPayout"]).toContain("until you add your bank");
    expect(enW["home.fj.payouts"]).toBe("Add your bank");
    expect(enW["home.fj.paidBody"]).toContain("it reaches your wallet {days} days");
    expect(enW["home.fj.paidBody"]).not.toContain("Helpr account");
    expect(esW["mt.pf.back"]).toContain("billetera");
    expect(esW["home.fj.paidBody"]).toContain("su billetera");
    expect(esW["home.fj.payouts"]).toBe("Agregue su banco");
    expect(esW["mt.pf.update"]).toContain("cuenta de pagos");
  });

  it("FTU-0698: Use this gift opens Post a Job with the gift only, never a budget set to the gift's value", () => {
    const page = read("src/pages/profile/GiftCard.tsx");
    expect(page).toContain("navigate(`/post-job?gift_card=${creditId}`)");
    expect(page).not.toMatch(/post-job\?budget=/);
  });

  it("FTU-1379: the picker says to tap a name, and an amount under $10 says the minimum", async () => {
    rpcResult.data = [{ user_id: "u2", full_name: "Jane Doe", avatar_url: null }];
    render(
      <RecipientPicker selected={null} onSelect={vi.fn()} onClearSelected={vi.fn()} mode="search" onModeChange={vi.fn()}
        emailValue="" onEmailChange={vi.fn()} emailValid={false} isSelfGiftEmail={false} />,
    );
    expect(screen.queryByText("Tap a name to choose them.")).toBeNull();
    fireEvent.change(screen.getByLabelText("Recipient — name or email"), { target: { value: "Jane" } });
    await waitFor(() => expect(screen.getByText("Tap a name to choose them.")).toBeTruthy());
    const page = read("src/pages/profile/GiftCard.tsx");
    expect(page).toMatch(/effectiveAmount > 0 && effectiveAmount < MIN_GIFT/);
    expect(page).toMatch(/\{amountTooSmall && \(\s*<p[^>]*data-gift-too-small/);
    expect(esW["gc.rp.tapName"]).toBeTruthy();
  });

  it("V-352: the recipient box says they don't need an account", () => {
    render(
      <RecipientPicker selected={null} onSelect={vi.fn()} onClearSelected={vi.fn()} mode="search" onModeChange={vi.fn()}
        emailValue="" onEmailChange={vi.fn()} emailValid={false} isSelfGiftEmail={false} />,
    );
    expect(screen.getByText("They don't need an account. If they're not on Louisiana Helpr yet, just type their email.")).toBeTruthy();
    expect(esW["gc.rp.noAccount"]).toBeTruthy();
    // The magnifier centres on its positioned parent, so the hint (and every
    // line below the box) must sit outside it or the icon drops below the input.
    const input = screen.getByRole("textbox");
    const iconParent = input.parentElement!;
    expect(iconParent.className).toContain("relative");
    expect(iconParent.querySelector("svg")).toBeTruthy();
    expect(iconParent.querySelector("[data-gift-no-account]")).toBeNull();
    expect(iconParent.querySelectorAll("p").length).toBe(0);
  });

  it("V-353: the gift form's step labels are 14px semibold in dark ink", () => {
    const picker = read("src/pages/profile/giftCards/RecipientPicker.tsx");
    const chips = read("src/pages/profile/giftCards/OccasionChips.tsx");
    const page = read("src/pages/profile/GiftCard.tsx");
    const label = /className="(?:block )?font-sans text-ds-14 font-semibold[^"]*"\s*style=\{\{ color: "hsl\(var\(--ink-deep\)\)" \}\}\s*>\s*\{wordInLang\("gc\.(\w+)"/g;
    const ids = [...picker.matchAll(label), ...chips.matchAll(label), ...page.matchAll(label)].map((m) => m[1]).sort();
    expect(ids).toEqual(["amount", "custom", "note", "occasion", "whoFor"]);
  });

  it("V-351: the card preview carries the H mark and the app's full name", () => {
    const { container } = render(<GiftCardPreview design={GIFT_OCCASIONS[0].designs[0]} amount={25} />);
    const brand = container.querySelector("[data-gift-brand]");
    expect(brand?.textContent?.trim()).toBe("Louisiana Helpr");
    expect(brand?.querySelector("img")?.getAttribute("src")).toBe("/helpr-logo-transparent-192.png");
    expect(screen.getByText("Good toward a job or a Declutter buy on Louisiana Helpr.")).toBeTruthy();
  });

  it("FTU-1383: a leftover gift names where it came from, and the used gift says what's left", () => {
    render(<CreditCard credit={gift({ id: "child", parent_credit_id: "parent" })} currentUserId="me" />);
    expect(screen.getByText("Left over from a gift card Jane D. sent. The rest paid for a job or purchase.")).toBeTruthy();
    cleanup();
    // Tax-due / Shops / Declutter split: the parent was lowered to what it paid.
    const lowered = gift({ id: "parent", amount: 30, status: "redeemed" });
    const loweredKid = gift({ id: "child", amount: 20, parent_credit_id: "parent", split_for_job_id: "job-1" });
    render(<CreditCard credit={lowered} currentUserId="me" split={giftSplitSummary(lowered, [lowered, loweredKid])} />);
    expect(screen.getByText("$30 used · $20 left")).toBeTruthy();
    // Q3-20 (FTU-1342): the received list moved into its own component, which GiftCard draws.
    expect(read("src/pages/profile/GiftCard.tsx")).toContain("<ReceivedGiftsSection");
    const page = read("src/pages/profile/giftCards/ReceivedGiftsSection.tsx");
    expect(page).toContain("split={giftSplitSummary(credit, myReceived)}");
    expect(esW["gc.leftOverFrom"]).toContain("{who}");
    expect(esW["gc.usedLeft"]).toContain("{left}");
  });

  it("FTU-1383: the settled job split keeps the parent at face value, so used is face minus leftover", () => {
    const parent = gift({ id: "parent", amount: 50, status: "redeemed" });
    const kid = gift({ id: "child", amount: 20, parent_credit_id: "parent" });
    expect(giftSplitSummary(parent, [parent, kid])).toEqual({ usedCents: 3000, leftCents: 2000 });
    render(<CreditCard credit={parent} currentUserId="me" split={giftSplitSummary(parent, [parent, kid])} />);
    expect(screen.getByText("$30 used · $20 left")).toBeTruthy();
    expect(screen.queryByText("$50 used · $20 left")).toBeNull();
  });

  it("FTU-1383: a gift put back after a cancel is not a leftover and adds nothing to left", () => {
    const parent = gift({ id: "parent", amount: 50, status: "redeemed" });
    const backFromJob = gift({ id: "r1", amount: 50, parent_credit_id: "parent", restored_from_job_id: "job-1" });
    const backFromOrder = gift({ id: "r2", amount: 50, parent_credit_id: "parent", restored_from_declutter_order_id: "ord-1" });
    expect(giftSplitSummary(parent, [parent, backFromJob, backFromOrder])).toBeNull();
    render(<CreditCard credit={backFromJob} currentUserId="me" />);
    expect(screen.queryByText(/Left over from a gift card/)).toBeNull();
    cleanup();
    render(<CreditCard credit={backFromOrder} currentUserId="me" />);
    expect(screen.queryByText(/Left over from a gift card/)).toBeNull();
    cleanup();
    render(<CreditCard credit={parent} currentUserId="me" split={giftSplitSummary(parent, [parent, backFromJob])} />);
    expect(screen.queryByText(/used ·/)).toBeNull();
  });

  it("FTU-1382: a pending gift reads Processing, abandoned checkouts are hidden, and the sent list is re-read for 20 s", async () => {
    render(<CreditCard credit={gift({ payment_status: "pending" })} perspective="sent" />);
    expect(screen.getByText("Processing")).toBeTruthy();
    expect(screen.queryByText("Refunded")).toBeNull();
    // PRO-08 (12-27): a pending one shows only to someone just back from paying.
    expect(read("src/pages/profile/GiftCard.tsx")).toContain('myDonated.filter((c) => c.payment_status !== "abandoned" && (justPaid || !isAwaitingPayment(c)))');
    cleanup();

    vi.useFakeTimers();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["gift-cards-sent", "me"], [{ payment_status: "pending" }]);
    const spy = vi.spyOn(qc, "invalidateQueries");
    const wrap = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=gift_card&gift=success"]}>{children}</MemoryRouter></QueryClientProvider>
    );
    renderHook(() => useGiftClaimAndReturn({ authLoading: false, userId: "me" }), { wrapper: wrap });
    expect(SENT_POLL_MS * SENT_POLL_TRIES).toBe(20_000);
    await act(async () => { vi.advanceTimersByTime(SENT_POLL_MS * 3); });
    expect(spy.mock.calls.filter((c) => JSON.stringify(c[0]).includes("gift-cards-sent")).length).toBeGreaterThanOrEqual(3);
    await act(async () => { vi.advanceTimersByTime(SENT_POLL_MS * SENT_POLL_TRIES); });
    expect(toastMock).toHaveBeenCalledWith("Your gift is processing. It will show here shortly.");
    expect(esW["gc.processing"]).toBeTruthy();
    expect(esW["gc.pill.processing"]).toBe("Procesando");
  });

  it("FTU-1023: an Amazon gift's email link opens its guide on that gift", () => {
    const app = "https://www.louisianahelpr.com";
    expect(emailLink("https://www.amazon.com/dp/B0X", "her", app, "Lego Snowman Ornaments")).toBe(`${app}/gift-guides/her#gift-lego-snowman-ornaments`);
    expect(emailLink("https://shopmy.us/p/1", "her", app, "Socks")).toBe("https://shopmy.us/p/1");
    for (const n of ["Crème Brûlée Kit", "  Big -- Thing!! ", "Señora's Café Mug 12oz"]) expect(edgePickAnchor(n)).toBe(appPickAnchor(n));
    expect(read("supabase/functions/_shared/email-templates/giftPriceAlert.tsx")).toContain("emailLink(i.href, i.guide, appUrl, i.name)");
  });
});
