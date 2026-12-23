// A3-96 (audit 11-01): Review showed a "Payment breakdown" with a "Your charges" header over nothing but the Total
// (most posters: no fee lines), then asked the same confirmation twice: a required "I've checked the details above"
// checkbox AND a button reading "Confirm details to continue". Now the header shows only over lines to break down,
// and the button keeps its own words ("Continue to payment"). Q4-68 (FTU-0280): it stays tappable; a tap with the box
// unticked says so under the box.
//
// JOB-123 (audit 12-03): the "Your charges" eyebrow repeated the "Payment breakdown" heading right above it; dropped.
// @mutate src/components/postjob/CheckoutStep.tsx |                   // A3-96: the checkbox above is the one ask; | : !confirmed ? "Confirm details to continue" // A3-96: the checkbox above is the one ask;
//
// F304 (audit 11-10, owner 2026-11-11 morning pop-up): a plain job's card was "Payment breakdown", an empty divider
// and "Total $25". Now it is "You pay $25" and "Held safely until you approve the work.", with no heading; the line
// under the button no longer repeats the hold. Anything with parts to break down keeps the heading and its Total.
// @mutate src/components/postjob/CheckoutStep.tsx |   const plainYouPay = !hasGift && !taxableLine && !budgetRowShown; |   const plainYouPay = false;
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CheckoutStepView } from "./CheckoutStepView";
import type { usePostJobForm } from "./usePostJobForm";

vi.mock("@/hooks/useStripeSalesTax", () => ({
  useStripeSalesTax: () => ({ salesTax: 0, loading: false, jurisdiction: null }),
}));

function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), title: "Mow my lawn", description: "Front and back, bag the clippings.", categoryLabel: "Yard work",
    category: "yard_work", imagePreviews: [], streetAddress: "123 Example St", city: "Delcambre", addrState: "LA", zipCode: "70528",
    dateNeeded: "2026-11-02", startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false, specialRequirements: "",
    isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isGroupJob: false, helpersNeeded: "2",
    isUrgent: false, urgentFeeNum: 0, budgetNum: 40, helprActivity: null, customerFeeAmount: 0, onboardingFeeAmount: 0,
    totalCharge: 40, hasGift: false, giftAppliedAmount: 0, giftCreditAmount: 0, giftLoading: false, giftUnavailable: false,
    confirmed: false, setConfirmed: vi.fn(), saveCardForFuture: false, setSaveCardForFuture: vi.fn(), saving: false,
    redirecting: false, uploading: false, uploadProgress: null, handleSubmit: vi.fn(), parish: "Vermilion",
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}

describe("A3-96: Review breaks down only what has parts, and asks once", () => {
  it("a plain job: no 'Your charges' header over the lone total", () => {
    render(<CheckoutStepView form={makeForm()} />);
    expect(screen.getByText("You pay")).toBeTruthy();
    expect(screen.queryByText("Your charges")).toBeNull();
  });

  it("F304 owner 11-11: a plain job reads 'You pay $40' and 'Held safely until you approve the work.', no heading or divider", () => {
    const { container } = render(<CheckoutStepView form={makeForm()} />);
    const row = container.querySelector("[data-plain-you-pay]");
    expect(row?.textContent?.replace(/\s+/g, "")).toBe("Youpay$40");
    expect(screen.getByText("Held safely until you approve the work.")).toBeTruthy();
    expect(screen.queryByText(/Payment breakdown/)).toBeNull();
    expect(screen.queryByText("Total")).toBeNull();
    // The hold is said once on the step.
    expect((container.textContent ?? "").split("Held safely").length - 1).toBe(1);
  });

  it("F304: a job with parts (an urgent bonus) keeps the Payment breakdown heading and its Total", () => {
    const { container } = render(<CheckoutStepView form={makeForm({ isUrgent: true, urgentFeeNum: 10, totalCharge: 50 })} />);
    expect(screen.getByText(/Payment breakdown/)).toBeTruthy();
    expect(screen.getByText("Total")).toBeTruthy();
    expect(container.querySelector("[data-plain-you-pay]")).toBeNull();
  });

  it("a job with a line to break down keeps the header", () => {
    render(<CheckoutStepView form={makeForm({ isUrgent: true, urgentFeeNum: 10, totalCharge: 50 })} />);
    expect(screen.getByText("Payment breakdown")).toBeTruthy();
    expect(screen.queryByText("Your charges")).toBeNull();
    expect(screen.getByText("Job budget")).toBeTruthy();
  });

  // JOB-118 (audit 12-03): a card-hold job more than 6 days out pays on a setup page (card and Link, no bank) and
  // its card is saved and held later, so the line under the button says so and names no bank.
  // @mutate src/components/postjob/CheckoutStep.tsx |   const savedForLater = holdSave && | const savedForLater = false &&
  it("a far-out card-hold job: no bank, the card is saved and held about 4 days before", () => {
    const far = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true, dateNeeded: far })} />);
    expect(screen.getByText(/Next: pay by card, Apple Pay or Google Pay on a secure page\. Your card is saved now and held about 4 days before the job\./)).toBeTruthy();
    expect(screen.queryByText(/or bank on a secure page/)).toBeNull();
  });
  // JOB-112 (owner 12-22): bank only when the job is 7 or more days out.
  // @mutate supabase/functions/_shared/cardHoldPlan.ts | start - nowMs >= BANK_PAY_MIN_LEAD_MS; | start - nowMs >= 0;
  it("a job this week names no bank", () => {
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true, dateNeeded: soon })} />);
    expect(screen.getByText(/Next: pay by card, Apple Pay or Google Pay on a secure page\./)).toBeTruthy();
    expect(screen.queryByText(/bank/i)).toBeNull();
  });
  it("a job over $300 and 10 days out names bank, when it is charged and what a refund costs", () => {
    const far = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    render(<CheckoutStepView form={makeForm({ cardHoldOn: true, dateNeeded: far, totalCharge: 400 })} />);
    expect(screen.getByText(/or bank on a secure page/)).toBeTruthy();
    expect(screen.getByText(/Pay by bank and it's charged when you post, and a refund is less the processing cost\./)).toBeTruthy();
  });

  // JOB-122 (audit 12-03): the $2 row is named like the Stripe line. The sub-line that said the fee "covers your ID
  // check when you hire" was left out at landing: it named a fee's purpose and put the poster's ID at hire (owner rule:
  // the poster's ID is asked at the offer).
  // @mutate src/lib/i18n/enPostJob.ts | "postJob.co.setupFee": "One-time setup fee", | "postJob.co.setupFee": "One-time account setup",
  it("a first post's $2 row is named like the Stripe line, once per account", () => {
    render(<CheckoutStepView form={makeForm({ onboardingFeeAmount: 2, totalCharge: 42 })} />);
    expect(screen.getByText("One-time setup fee")).toBeTruthy();
    expect(screen.getByText("(first job only)")).toBeTruthy();
  });

  it("unticked: the button keeps its own words and stays tappable (FTU-0280, Q4-68); it never repeats the checkbox", () => {
    render(<CheckoutStepView form={makeForm()} />);
    expect(screen.getByLabelText(/I've checked the details above/)).toBeTruthy();
    const btn = screen.getByRole("button", { name: /Continue to secure checkout/ });
    // FTU-0280 / FTU-1708 (Q4-68): a greyed button took no tap and said nothing; a tap now says what's missing.
    expect(btn).not.toBeDisabled();
    expect(screen.queryByText(/Confirm details to continue/)).toBeNull();
  });
});
