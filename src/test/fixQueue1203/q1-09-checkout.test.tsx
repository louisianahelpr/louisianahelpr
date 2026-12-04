/**
 * Fix queue 12-03, packet Q1-09, JOB-100: under a card hold (card_hold_at_post) Checkout always saves the card
 * off-session (cardHoldPlan.ts holdCheckoutPaymentMethodOptions: a hold that nears expiry is renewed on it, and the
 * hire is charged to it). The Review switch still read "Save card for next time... It's charged only when you pay",
 * so a poster who left it off thought the card was not kept, and was then charged at the hire without a tap. Under a
 * hold the row now says what is true: the card is kept for this job, and the switch adds next time.
 *
 * @mutate src/components/postjob/CheckoutStep.tsx | {tr(holdSave ? "postJob.m.saveCardHoldLabel" : "postJob.m.saveCard")} | {tr("postJob.m.saveCard")}
 * @mutate src/components/postjob/CheckoutStep.tsx |               {holdSave\n                ? tr("postJob.m.saveCardHold")\n                : isRecurring |               {isRecurring
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";

vi.mock("@/hooks/useStripeSalesTax", () => ({
  useStripeSalesTax: () => ({ salesTax: 0, loading: false, jurisdiction: null }),
}));

const { CheckoutStepView } = await import("@/pages/post-job/CheckoutStepView");
const { holdCheckoutPaymentMethodOptions } = await import("../../../supabase/functions/_shared/cardHoldPlan");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), title: "Clean my kitchen", description: "Counters, floor and the stove top.", categoryLabel: "Cleaning",
    category: "cleaning", imagePreviews: [], streetAddress: "314 Lynn St", city: "Delcambre", addrState: "LA", zipCode: "70528",
    dateNeeded: "2026-11-03", startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false, specialRequirements: "",
    isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isUrgent: false, urgentFeeNum: 0, budgetNum: 40, helprActivity: null, customerFeeAmount: 0, onboardingFeeAmount: 0,
    totalCharge: 40, hasGift: false, giftAppliedAmount: 0, giftCreditAmount: 0, giftLoading: false, giftUnavailable: false,
    confirmed: false, setConfirmed: vi.fn(), saveCardForFuture: false, setSaveCardForFuture: vi.fn(), saving: false,
    redirecting: false, uploading: false, uploadProgress: null, handleSubmit: vi.fn(), parish: "Vermilion",
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}

const saveRow = () => (document.querySelector('label[for="save-card"]')?.textContent ?? "").replace(/\s+/g, " ");

afterEach(() => { cleanup(); __resetLangForTests(); });

describe("Q1-09 JOB-100", () => {
  it("JOB-100: under a card hold the save row says the card is kept for the hire, and never 'charged only when you pay'", async () => {
    // The server fact the copy follows: a hold checkout always saves the card off-session.
    const opts = holdCheckoutPaymentMethodOptions(undefined);
    expect(opts.card.setup_future_usage).toBe("off_session");

    render(<CheckoutStepView form={makeForm({ cardHoldOn: true })} />);
    const held = saveRow();
    expect(held.length).toBeGreaterThan(10);
    expect(held).toMatch(/Use this card next time/);
    expect(held).toMatch(/charged when you hire/);
    expect(held).not.toMatch(/charged only when you pay/);
    expect(held).not.toMatch(/Save card for next time/);
    cleanup();

    // Without a hold the row is as it was.
    render(<CheckoutStepView form={makeForm({ cardHoldOn: false })} />);
    expect(saveRow()).toMatch(/Save card for next time/);
    cleanup();

    // A repeating job under a hold keeps its own line (it forces the save, locked on).
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true, isRecurring: true })} />);
    expect(saveRow()).toMatch(/repeating job saves your card/);
    cleanup();

    // Spanish has its own words for the hold row.
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true })} />);
    expect(saveRow()).toMatch(/Usar esta tarjeta la próxima vez/);
    expect(screen.queryByText(/Use this card next time/)).toBeNull();
  });
});
