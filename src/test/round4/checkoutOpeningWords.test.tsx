/**
 * JOB-071 (owner, Dec 22): the wait between the pay tap and Stripe says "Opening secure checkout..." at once, in both
 * languages, and nothing is paid or created before the tap. The button said "Processing...", which reads as a charge.
 *
 * @mutate src/components/postjob/CheckoutStep.tsx |                 ? giftCoversEverything ? tr("postJob.co.processing") : tr("postJob.co.opening") |                 ? tr("postJob.co.processing")
 * @mutate src/pages/post-job/RedirectingOverlay.tsx | {wordInLang("postJob.co.opening", "Opening secure checkout…")}\n      </p> | Taking you to secure checkout…\n      </p>
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";

vi.mock("@/hooks/useStripeSalesTax", () => ({
  useStripeSalesTax: () => ({ salesTax: 0, loading: false, jurisdiction: null }),
}));

const { CheckoutStepView } = await import("@/pages/post-job/CheckoutStepView");
const { RedirectingOverlay } = await import("@/pages/post-job/RedirectingOverlay");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), title: "Clean my kitchen", description: "Counters, floor and the stove top.", categoryLabel: "Cleaning",
    category: "cleaning", imagePreviews: [], streetAddress: "100 Example St", city: "Lafayette", addrState: "LA", zipCode: "70501",
    dateNeeded: "2026-11-03", startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false, specialRequirements: "",
    isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isUrgent: false, urgentFeeNum: 0, budgetNum: 40, helprActivity: null, customerFeeAmount: 0, onboardingFeeAmount: 0,
    totalCharge: 40, hasGift: false, giftAppliedAmount: 0, giftCreditAmount: 0, giftLoading: false, giftUnavailable: false,
    confirmed: false, setConfirmed: vi.fn(), saveCardForFuture: false, setSaveCardForFuture: vi.fn(), saving: false,
    redirecting: false, uploading: false, uploadProgress: null, handleSubmit: vi.fn(), parish: "Vermilion",
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}

afterEach(() => { cleanup(); __resetLangForTests(); });

describe("JOB-071", () => {
  it("the pay button says secure checkout is opening as soon as the tap is taken", () => {
    render(<CheckoutStepView form={makeForm({ confirmed: true, saving: true })} />);
    expect((screen.getByRole("button", { name: /Opening secure checkout…/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a post a gift covers has no checkout, so it does not claim one", () => {
    render(<CheckoutStepView form={makeForm({ confirmed: true, saving: true, hasGift: true, giftAppliedAmount: 40, totalCharge: 0 })} />);
    expect(screen.getByRole("button", { name: /Processing…/ })).toBeTruthy();
    expect(screen.queryByText(/Opening secure checkout/)).toBeNull();
  });

  it("the full-screen wait says the same words, and speaks Spanish", async () => {
    render(<RedirectingOverlay />);
    expect(screen.getByText("Opening secure checkout…")).toBeTruthy();
    cleanup();
    act(() => setLang("es"));
    await ensureLangLoaded();
    render(<RedirectingOverlay />);
    expect(screen.getByText("Abriendo el pago seguro…")).toBeTruthy();
  });
});
