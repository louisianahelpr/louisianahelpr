// @mutate src/components/postjob/CheckoutGlanceCard.tsx | className="text-ds-13 text-foreground leading-relaxed line-clamp-3 text-left" | className="text-ds-13 text-foreground leading-relaxed line-clamp-3 text-right"
// @mutate src/components/postjob/CheckoutGlanceCard.tsx | {composeJobAddress({ streetAddress, city, state: addrState, zipCode })} | {[streetAddress, city, addrState, zipCode].filter(Boolean).join(", ")}
/**
 * Owner, 2026-10-01, on the Post a job "Order Summary" (review) screen:
 * "Remove detail and review and pay at the top. Category should be seperate
 * from the title in its own space. Description should be right aligned like
 * the other stufff" + "no need to show vermilion parish in the location or
 * any parish".
 *
 * Class check over EVERY row of the "Your post at a glance" card: each row is
 * a label + one value, and every value is right-aligned. Plus: no step rail on
 * the review screen, Category is its own row (not stacked under the title),
 * and no row names a parish.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CheckoutStepView } from "./CheckoutStepView";
import type { usePostJobForm } from "./usePostJobForm";

vi.mock("@/hooks/useStripeSalesTax", () => ({
  useStripeSalesTax: () => ({ salesTax: 0, loading: false, jurisdiction: null }),
}));

function makeForm(): ReturnType<typeof usePostJobForm> {
  const form = {
    setStep: vi.fn(),
    title: "Clean my room",
    description: "Help clean my room ".repeat(12).trim(),
    categoryLabel: "Cleaning",
    category: "cleaning",
    imagePreviews: [],
    streetAddress: "123 Example St",
    city: "Delcambre",
    addrState: "LA",
    zipCode: "70528",
    dateNeeded: "2026-10-03",
    startTime: "09:00",
    estimatedHours: "",
    isFlexibleSchedule: false,
    specialRequirements: "",
    isRecurring: false,
    recurrenceInterval: "",
    recurrenceEndDate: "",
    recurrenceDays: [],
    recurrenceWeeks: 0,
    isUrgent: false,
    urgentFeeNum: 0,
    budgetNum: 30,
    helprActivity: null,
    customerFeeAmount: 2,
    onboardingFeeAmount: 0,
    totalCharge: 32,
    hasGift: false,
    giftAppliedAmount: 0,
    giftCreditAmount: 0,
    giftLoading: false,
    giftUnavailable: false,
    confirmed: false,
    setConfirmed: vi.fn(),
    saveCardForFuture: false,
    setSaveCardForFuture: vi.fn(),
    saving: false,
    redirecting: false,
    uploading: false,
    uploadProgress: null,
    handleSubmit: vi.fn(),
    parish: "Vermilion",
  };
  return form as unknown as ReturnType<typeof usePostJobForm>;
}

function glanceRows(): HTMLElement[] {
  const heading = screen.getByText(/your post at a glance/i);
  const card = heading.closest(".liquid-glass") as HTMLElement;
  const list = card.querySelector(".divide-y") as HTMLElement;
  return Array.from(list.children) as HTMLElement[];
}

describe("Order Summary review card (owner 2026-10-01)", () => {
  it("has no DETAILS → REVIEW AND PAY step rail", () => {
    render(<CheckoutStepView form={makeForm()} />);
    expect(screen.queryByText(/review and pay/i)).toBeNull();
    expect(screen.queryByRole("group", { name: /step \d of \d/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /go back to edit job details/i })).toBeNull();
  });

  // Design audit r2 #8 (11-17, owner approved every finding): the multi-line rows (Details, Location) stack the label
  // above a left-aligned value; the one-line rows keep a right-aligned value beside the label.
  it("every glance row is a label plus one value: right-aligned beside it, or left-aligned under it when multi-line", () => {
    render(<CheckoutStepView form={makeForm()} />);
    const rows = glanceRows();
    // Job, Category, Details, Location, When at minimum (the Total row moved to the Payment breakdown, audit 11-01 JA-45).
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const row of rows) {
      const kids = Array.from(row.children) as HTMLElement[];
      expect(kids.length, `row "${row.textContent}" has label + value`).toBe(2);
      const stacked = /Details|Location/.test(kids[0].textContent ?? "");
      expect(kids[1].className, `value of "${kids[0].textContent}" alignment`).toMatch(stacked ? /\btext-left\b/ : /\btext-right\b/);
      if (stacked) expect(row.className).toMatch(/\bflex-col\b/);
    }
  });

  it("Category is its own row, separate from the Job title", () => {
    render(<CheckoutStepView form={makeForm()} />);
    const rows = glanceRows();
    const label = (r: HTMLElement) => (r.children[0] as HTMLElement).textContent?.trim();
    const jobIdx = rows.findIndex((r) => label(r) === "Job");
    const catIdx = rows.findIndex((r) => label(r) === "Category");
    expect(jobIdx).toBeGreaterThanOrEqual(0);
    expect(catIdx).toBe(jobIdx + 1);
    expect(rows[jobIdx].textContent).not.toContain("Cleaning");
    expect(rows[catIdx].textContent).toContain("Cleaning");
  });

  it("the Details value is left-aligned under its label (design audit r2 #8)", () => {
    render(<CheckoutStepView form={makeForm()} />);
    const details = glanceRows().find((r) => (r.children[0] as HTMLElement).textContent?.trim() === "Details");
    expect(details).toBeDefined();
    expect((details!.children[1] as HTMLElement).className).toMatch(/\btext-left\b/);
  });

  // Polish audit 11-27 #44: "Delcambre, LA 70528", no comma between the state and the ZIP.
  it("Location shows the address only, never a parish", () => {
    render(<CheckoutStepView form={makeForm()} />);
    const loc = glanceRows().find((r) => /Location/.test((r.children[0] as HTMLElement).textContent ?? ""));
    expect(loc).toBeDefined();
    expect((loc!.children[1] as HTMLElement).textContent?.trim()).toBe("123 Example St, Delcambre, LA 70528");
    for (const row of glanceRows()) expect(row.textContent).not.toMatch(/parish/i);
  });
});

// Roadmap F3 (owner 2026-10-14/15): the poster pays exactly the job price. No
// service fee, no card-cost line, and the urgent bonus is part of the price
// with no card fee of its own (F3b, 2026-10-15; it replaced Q362's fold).
// useJobDerived prices both at 0, as create-payment does.
// @mutate src/components/postjob/CheckoutStep.tsx | {customerFeeAmount > 0 && ( | {(customerFeeAmount >= 0) && (
// @mutate src/components/postjob/CheckoutStep.tsx | {isUrgent && urgentCardFeeAmount > 0 && ( | {isUrgent && urgentCardFeeAmount >= 0 && (
describe("the poster pays the job price only (F3)", () => {
  it("an urgent post shows the bonus and no service fee or card-fee row", () => {
    const base = makeForm();
    const form = { ...base, customerFeeAmount: 0, urgentCardFeeAmount: 0, isUrgent: true, urgentFeeNum: 15, totalCharge: Number(base.budgetNum) + 15 };
    render(<CheckoutStepView form={form as unknown as ReturnType<typeof usePostJobForm>} />);
    expect(screen.queryByText("Urgent bonus card fee")).toBeNull();
    expect(screen.queryByText(/^Service fee/)).toBeNull();
    expect(screen.queryByText(/Goes to Helpr/)).toBeNull();
  });

  it("shows no card fee line on a job that is not urgent", () => {
    render(<CheckoutStepView form={makeForm()} />);
    expect(screen.queryByText("Urgent bonus card fee")).toBeNull();
  });
});
