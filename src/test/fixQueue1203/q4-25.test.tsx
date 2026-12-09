/**
 * Fix queue 1203, packets Q4-25 + Q4-135 (screen half): the inbox, the notifications list and the referral cash-out.
 *
 * V-279: refund rows showed "(refund reference re_3Ui1...)" in the list text. The list drops the Stripe id; the email
 * and the notice's link still carry it.
 * V-280: good money news (refund, hold released, not charged, card saved) wore the same rust "$" as a problem. It wears
 * the success tone and a glyph for what happened; other money notices keep rust.
 * V-283 (body part): the message was two 13px light lines that cut the key fact mid-word; it is three 16px lines in
 * the full olive now.
 * V-257: the inbox's last chip faded to a grey blob. Only the last 24px of the row fade, and the inbox chips are tighter.
 * V-272: the chat job card's details row sat between the icon and the price, so "6 PM" was cut off at 375. It takes
 * the card's full width under the title row (still one line, owner 11-27).
 * FTU-1362: a referral cash-out that worked said nothing (the card just vanished). It says "$10.00 is on its way to
 * your bank." in a toast and in a line under the tiles.
 *
 * @mutate src/components/notificationPanel/NotificationMessage.tsx |   const text = listNoticeText(raw); |   const text = raw;
 * @mutate src/components/notificationPanel/NotificationLeading.tsx |   const goodGlyph = money ? goodMoneyGlyph(n.title ?? "") : null; |   const goodGlyph = null;
 * @mutate src/components/notificationPanel/NotificationMessage.tsx | text-ds-15 leading-snug [overflow-wrap:anywhere]${open ? "" : " line-clamp-3"} | text-ds-13 [overflow-wrap:anywhere]${open ? "" : " line-clamp-2"}
 * @mutate src/index.css | #000 calc(100% - 24px), transparent);\n  mask-image | #000 88%, transparent);\n  mask-image
 * @mutate src/components/ReferralSection.tsx |         setCashedOut(paid); |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationMessage } from "@/components/notificationPanel/NotificationMessage";
import { NotificationLeading } from "@/components/notificationPanel/NotificationLeading";
import { listNoticeText } from "@/components/notificationPanel/notificationPanelHelpers";
import type { Notification } from "@/components/notificationPanel/types";
import ReferralSection from "@/components/ReferralSection";
import { blankComments, blankCssComments } from "@/test/helpers/blankNonCode";

const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invokeMock(...args) } },
}));
vi.mock("@/components/referral/EnterReferralCodeCard", () => ({ EnterReferralCodeCard: () => null }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
vi.mock("@/hooks/useReferralData", () => ({
  useReferralData: () => ({
    data: {
      referralCode: "ABC123",
      credits: [
        { id: "c1", amount: 5, reason: "referrer_bonus", redeemed: false, created_at: "2026-09-01T00:00:00Z" },
        { id: "c2", amount: 5, reason: "referrer_bonus", redeemed: false, created_at: "2026-09-02T00:00:00Z" },
      ],
      referralCount: 2,
      hasStripeAccount: true,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/authRedirects", () => ({ getPublicSiteUrl: () => "https://louisianahelpr.com", getPublicReturnUrl: () => "https://louisianahelpr.com/profile" }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared"), copyToClipboard: vi.fn(async () => true) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticHeavy: vi.fn(), hapticSuccess: vi.fn(), hapticWarning: vi.fn(), hapticError: vi.fn() }));
const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) }),
}));

const REFUND =
  'We refunded $18.97 for "Lamp" to your Visa ending 4242 (refund reference re_3Ui1HWKp2H4b7tEC0qiVg1HU). It usually shows on your statement within 5-10 business days.';
const notice = (over: Partial<Notification>): Notification =>
  ({ id: "n1", title: "Refund issued: $18.97", message: REFUND, type: "payment", read: false, created_at: new Date().toISOString(), link: null, job_id: null, actor_id: null, ...over }) as Notification;

describe("V-279: no Stripe id in the notifications list", () => {
  it("V-279: the refund row reads without the reference, and keeps the statement line", () => {
    expect(listNoticeText(REFUND)).toBe('We refunded $18.97 for "Lamp" to your Visa ending 4242. It usually shows on your statement within 5-10 business days.');
    expect(listNoticeText("We released the $12.00 hold on your card (reference pi_3Abc123). You were not charged that amount.")).toBe(
      "We released the $12.00 hold on your card. You were not charged that amount.",
    );
    render(<NotificationMessage text={REFUND} />);
    const p = document.querySelector("[data-notif-message]")!;
    expect(p.textContent).not.toMatch(/re_3Ui1|reference/);
    expect(p.textContent).toContain("5-10 business days");
  });

  it("V-279: words that only look alike are left alone", () => {
    const plain = "Your reference letter is ready (see the job).";
    expect(listNoticeText(plain)).toBe(plain);
  });
});

describe("V-280: good money news is not dressed as a problem", () => {
  const tint = (n: Notification) => {
    const { container, unmount } = render(<NotificationLeading n={n} face={undefined} />);
    const el = container.querySelector("[data-notif-tint]") as HTMLElement;
    const out = { tint: el.getAttribute("data-notif-tint"), color: el.style.color, svg: el.querySelector("svg")?.getAttribute("class") ?? "" };
    unmount();
    return out;
  };

  it("V-280: refund, hold released, not charged and card saved wear the success tone and their own glyph", () => {
    for (const title of ["Refund issued: $18.97", "Payment hold released: $12.00", "Your card was not charged", "Card saved"]) {
      const r = tint(notice({ title }));
      expect(r.tint, title).toBe("good");
      expect(r.color, title).toBe("hsl(var(--success-ink))");
      expect(r.svg, title).not.toMatch(/dollar-sign/);
    }
    expect(tint(notice({ title: "Refund issued: $18.97" })).svg).toMatch(/undo-2/);
    expect(tint(notice({ title: "Card saved" })).svg).toMatch(/credit-card/);
    expect(tint(notice({ title: "Your card was not charged" })).svg).toMatch(/check/);
  });

  it("V-280: other money notices keep the money colour, and a warning keeps the warning tone", () => {
    expect(tint(notice({ title: "Payment received", message: "You were paid $40." })).tint).toBe("money");
    expect(tint(notice({ title: "Card saved", type: "warning" })).tint).toBe("warn");
  });
});

describe("V-283: the notice body is readable", () => {
  it("V-283: three lines of 16px text in the full olive, with More past that", () => {
    render(<NotificationMessage text={"Your Helpr is paid Friday. ".repeat(6)} />);
    const p = document.querySelector("[data-notif-message]") as HTMLElement;
    expect(p.className).toMatch(/\bline-clamp-3\b/);
    expect(p.className).toMatch(/\btext-ds-15\b/);
    expect(p.className).not.toMatch(/text-ds-13|line-clamp-2/);
    expect(p.style.color).toBe("hsl(var(--olivewood))");
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy();
  });
});

describe("V-257 + V-272: nothing cut off at 375", () => {
  const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");
  it("V-257: only the last 24px of a continuing chip row fade, and the inbox chips are tighter on a phone", () => {
    const fade = /\.chip-row\[data-more\] \{([^}]*)\}/.exec(blankCssComments(css))?.[1] ?? "";
    expect(fade).toMatch(/-webkit-mask-image: linear-gradient\(to right, #000 calc\(100% - 24px\), transparent\)/);
    expect(fade).toMatch(/\bmask-image: linear-gradient\(to right, #000 calc\(100% - 24px\), transparent\)/);
    expect(fade).not.toMatch(/88%/);
    const inbox = /\[data-testid="messages-filter-chips"\]\.chip-row > button \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(inbox).toMatch(/padding: 0 0\.75rem !important/);
    // The inbox row really carries that test id.
    expect(readFileSync(resolve(__dirname, "../../pages/messages/useMessageSections.tsx"), "utf8")).toContain('testId="messages-filter-chips"');
  });

  it("V-272: the chat job card's details row is its own full-width row, not squeezed beside the price", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/messages/chatView/DealCard.tsx"), "utf8"));
    const header = src.indexOf('<div className="flex items-start gap-3">');
    // V-270: the poster's price box is PosterDealPrice (it carries data-deal-paid).
    const priceEnd = src.indexOf("<PosterDealPrice");
    const meta = src.indexOf('data-deal-meta=""');
    expect(header).toBeGreaterThan(-1);
    expect(priceEnd).toBeGreaterThan(header);
    // After the header row (icon, title, price) closes: a sibling of it, so it spans the card.
    expect(meta).toBeGreaterThan(priceEnd);
    const raw = readFileSync(resolve(__dirname, "../../components/messages/chatView/DealCard.tsx"), "utf8");
    expect(raw.slice(raw.indexOf("<PosterDealPrice"))).toMatch(/^[^]*?\/>\s*\)\}\s*<\/div>\s*\{\/\*[^]*?\*\/\}\s*<div className="-mt-2 font-sans text-ds-12 text-muted-foreground" data-deal-meta="">/);
  });
});

describe("FTU-1362: a cash-out that worked says so", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  // The line under the tiles says it; toast.success renders nothing (src/lib/toastPolicy.ts), so it is not used.
  it("FTU-1362: the line under the tiles names the amount on its way to the bank", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, amount: 10, transfer_id: "tr_1" }, error: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ReferralSection userId="helper-1" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "$10" }));
    const line = await screen.findByTestId("referral-cashed-out");
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(line.textContent).toMatch(/^\$10(\.00)? is on its way to your bank\.$/);
    expect(line.getAttribute("role")).toBe("status");
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("FTU-1362: a refused cash-out says nothing about money on its way", async () => {
    invokeMock.mockResolvedValue({ data: { error: "No available credits to cash out." }, error: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ReferralSection userId="helper-1" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "$10" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("No available credits to cash out."));
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(screen.queryByTestId("referral-cashed-out")).toBeNull();
  });

  it("FTU-1362: the line is in both languages", () => {
    expect(readFileSync(resolve(__dirname, "../../lib/i18n/enAccount.ts"), "utf8")).toContain('"ref.cashedOut": "${amount} is on its way to your bank."');
    expect(readFileSync(resolve(__dirname, "../../lib/i18n/esAccount.ts"), "utf8")).toContain('"ref.cashedOut": "Sus ${amount} van en camino a su banco."');
  });
});
