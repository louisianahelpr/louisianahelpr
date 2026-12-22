/**
 * Fix queue 12-03, packet Q1-09, JOB-100: under a card hold (card_hold_at_post) Checkout always saves the card
 * off-session (cardHoldPlan.ts holdCheckoutPaymentMethodOptions: a hold that nears expiry is renewed on it, and the
 * hire is charged to it). The Review switch still read "Save card for next time... It's charged only when you pay",
 * so a poster who left it off thought the card was not kept, and was then charged at the hire without a tap. Under a
 * hold the row now says what is true: the card is kept for this job, and the switch adds next time.
 *
 * Review 12-06 (JOB-100, the rest): the plain save row's "or automatically where you turned on automatic charges" told a
 * newcomer nothing; it now names the charges (automatic tips, repeating jobs). Settings > Payment methods said cards are
 * kept "for your next checkout", which missed the card a hold keeps for the job with the switch off; it now says so.
 *
 * @mutate src/components/postjob/CheckoutStep.tsx |                 : tr("postJob.m.saveCardStripePay")} |                 : tr("postJob.m.saveCardStripe")}
 * @mutate src/components/postjob/CheckoutStep.tsx |                 ? tr("postJob.m.saveCardRepeatPay") |                 ? tr("postJob.m.saveCardRepeat")
 * @mutate src/components/profile/PaymentMethodsRow.tsx | {t("acct.paymentMethodsKept")} | {t("acct.paymentMethodsBody")}
 * @mutate src/components/postjob/CheckoutStep.tsx | {tr(holdSave ? "postJob.m.saveCardHoldLabel" : "postJob.m.saveCard")} | {tr("postJob.m.saveCard")}
 * @mutate src/components/postjob/CheckoutStep.tsx |               {holdSave\n                ? tr("postJob.m.saveCardHold")\n                : isRecurring |               {isRecurring
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

    // Without a hold: the same label, and the charges named plainly (review 12-06), not "automatic charges".
    render(<CheckoutStepView form={makeForm({ cardHoldOn: false })} />);
    const plain = saveRow();
    expect(plain).toMatch(/Save card for next time/);
    expect(plain).toMatch(/charged when you pay, and for automatic tips or repeating jobs if you turn those on/);
    expect(plain).not.toMatch(/automatic charges/);
    cleanup();

    // A repeating job under a hold keeps its own line (it forces the save, locked on).
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true, isRecurring: true })} />);
    expect(saveRow()).toMatch(/repeating job saves your card/);
    cleanup();

    // A repeating job without a hold names automatic tips too, never the vague "automatic charges" (review 12-06).
    render(<CheckoutStepView form={makeForm({ cardHoldOn: false, isRecurring: true })} />);
    expect(saveRow()).toMatch(/repeating job saves your card/);
    expect(saveRow()).toMatch(/used for automatic tips if you turn those on/);
    expect(saveRow()).not.toMatch(/automatic charges/);
    cleanup();

    // Spanish has its own words for the hold row.
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true })} />);
    expect(saveRow()).toMatch(/Usar esta tarjeta la próxima vez/);
    expect(screen.queryByText(/Use this card next time/)).toBeNull();
    cleanup();
    render(<CheckoutStepView form={makeForm({ cardHoldOn: false })} />);
    expect(saveRow()).toMatch(/propinas automáticas o trabajos que se repiten/);
    expect(saveRow()).not.toMatch(/cobros automáticos/);
    cleanup();
    render(<CheckoutStepView form={makeForm({ cardHoldOn: false, isRecurring: true })} />);
    expect(saveRow()).toMatch(/se usa para propinas automáticas si usted las activa/);
    expect(saveRow()).not.toMatch(/cobros automáticos/);
  });

  it("JOB-100: Settings > Payment methods names the card kept for a job, in English and Spanish", async () => {
    const { enAccount } = await import("@/lib/i18n/enAccount");
    const { esAccount } = await import("@/lib/i18n/esAccount");
    const settings = readFileSync(join(process.cwd(), "src/components/profile/PaymentMethodsRow.tsx"), "utf8");
    // FTU-1417 (Q3-39): the same words in two parts (paymentMethodsKept + the Help link).
    expect(settings).toContain('t("acct.paymentMethodsKept")');
    expect(settings).not.toContain('t("acct.paymentMethodsBody")');
    const en = enAccount["acct.paymentMethodsKept"];
    expect(en).toMatch(/a job you posted/);
    expect(en).toMatch(/Use this card next time/);
    expect(en).not.toMatch(/for your next checkout/);
    expect(en).not.toMatch(/\u2014/);
    const es = esAccount["acct.paymentMethodsKept"];
    expect(es).toMatch(/un trabajo que usted publicó/);
    expect(es).toMatch(/Usar esta tarjeta la próxima vez/);
  });
});
