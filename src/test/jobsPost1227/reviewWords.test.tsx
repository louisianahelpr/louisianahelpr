// @mutate src/components/postjob/CheckoutStep.tsx | tr(seriesVisitPaidByHand(visitTotal) ? "pjm.saveCardByHand" : "postJob.m.saveCardRepeatPay") | tr("postJob.m.saveCardRepeatPay")
// @mutate src/components/postjob/CheckoutBudgetLine.tsx | (shareOf(budgetNum) + shareOf(crewBonus)) / 100 | shareOf(budgetNum) / 100
// @mutate src/pages/post-job/CheckoutStepView.tsx |         materials={quoteAsk ? null : materials} |         materials={null}
// @mutate src/components/postjob/BudgetSection.tsx | isUrgent && (customUrgentFee \|\| (urgentFee.trim() !== "" && !presetFee)); | isUrgent && customUrgentFee;
// @mutate src/components/postjob/BudgetSection.tsx | {isGroupJob ? tr("pjm.urgent.crewHelp") : tr("postJob.f.urgentHelp")} | {tr("postJob.f.urgentHelp")}
// @mutate src/pages/post-job/SubmitLabel.tsx | <span className="min-w-0 whitespace-normal text-center">{label}</span> | <span className="min-w-0 truncate">{label}</span>
/**
 * Audit 12-27, the words of Post a job's Repeats panel, price step and Review.
 * JPO-07: they are in the reader's language. JPO-08: Review shows the materials note. JPO-06: a $37 bonus is "Other" with
 * 37 in its box. JPO-12: at $300 a visit no line says the card is charged on its own. JPO-13: a date in another year has
 * its year. JPO-14: the button's word is never cut. JPO-27: a crew's bonus is split, and "each" counts it.
 */
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { RecurringSchedulePicker } from "@/components/postjob/RecurringSchedulePicker";
import { CheckoutRepeatsRow } from "@/components/postjob/CheckoutRepeatsRow";
import { HelprActivityNote } from "@/components/postjob/HelprActivityNote";
import { MaterialsToggle } from "@/components/postjob/MaterialsToggle";
import { BudgetSection } from "@/components/postjob/BudgetSection";
import { SubmitLabel } from "@/pages/post-job/SubmitLabel";
import { CheckoutStepView } from "@/pages/post-job/CheckoutStepView";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";

vi.mock("@/hooks/useStripeSalesTax", () => ({ useStripeSalesTax: () => ({ salesTax: 0, loading: false, jurisdiction: null }) }));

const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });
const noop = () => {};

beforeEach(() => { setLang("en"); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-28T18:00:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); __resetLangForTests(); });

const picker = (over: Partial<Parameters<typeof RecurringSchedulePicker>[0]> = {}) =>
  render(<RecurringSchedulePicker days={[1, 3]} setDays={noop} weeks={4} setWeeks={noop} startDate="2026-12-30" budget={80} splitOk={false} setSplitOk={noop} {...over} />);

function form(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: noop, title: "Mow my lawn", description: "Front and back.", categoryLabel: "Yard work", category: "yard_work",
    imagePreviews: [], streetAddress: "123 Example St", city: "Delcambre", addrState: "LA", zipCode: "70528",
    dateNeeded: "2026-12-30", startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false, specialRequirements: "",
    isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isGroupJob: false, helpersNeeded: "2", isUrgent: false, urgentFeeNum: 0, budgetNum: 80, helprActivity: null,
    customerFeeAmount: 0, onboardingFeeAmount: 0, totalCharge: 80, hasGift: false, giftAppliedAmount: 0, giftCreditAmount: 0,
    confirmed: false, setConfirmed: noop, saveCardForFuture: false, setSaveCardForFuture: noop, handleSubmit: noop, parish: "Vermilion",
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}

describe("JPO-07: the Repeats panel and Review in Spanish", () => {
  it("the whole panel, its days and its money line", async () => {
    await spanish();
    const { container } = picker();
    const text = container.textContent ?? "";
    for (const words of ["Se repite", "¿Qué días?", "¿Por cuántas semanas?", "4 semanas", "¿Quién hace las visitas?", "8 visitas", "en mano de obra", "Primera visita", "por visita. Usted paga"]) {
      expect(text, words).toContain(words);
    }
    expect(text).not.toMatch(/Repeats|Which days|weeks|visits|in labor|One Helpr for|a few days/);
    expect([...container.querySelectorAll("#recurrence-days button")].map((b) => b.textContent)).toEqual(["do", "lu", "ma", "mi", "ju", "vi", "sá"]);
  });

  it("English reads as before", () => {
    const { container } = picker();
    expect([...container.querySelectorAll("#recurrence-days button")].map((b) => b.textContent)).toEqual(["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
    expect(container.textContent).toContain("8 visits · $640 in labor");
  });

  it("Review's rows, the parish note and the materials box", async () => {
    await spanish();
    const { container } = render(<>
      <CheckoutRepeatsRow recurrenceDays={[1, 3]} visitCount={8} endDate="2027-01-25" />
      <HelprActivityNote activity={{ count: 3, parish: "East Baton Rouge" } as never} />
      <MaterialsToggle includeMaterials setIncludeMaterials={noop} materialsNote="" setMaterialsNote={noop} />
    </>);
    const text = container.textContent ?? "";
    expect(text).toContain("lun, mié · 8 visitas hasta el");
    expect(text).toContain("3 Helprs trabajan en la parroquia East Baton Rouge.");
    expect(text).toContain("Yo pongo los materiales");
    expect(text).not.toMatch(/Repeats|visits|through|Parish|provide/);
  });
});

describe("JPO-13: a date in another year names its year", () => {
  it("a 52-week job's last visit reads next year, on the form and on Review", () => {
    const { container } = picker({ days: [1, 3, 5], weeks: 52 });
    expect(container.querySelector("[data-series-first-last]")?.textContent).toBe("First visit Wed, Dec 30 · last Mon, Dec 27, 2027");
    const row = render(<CheckoutRepeatsRow recurrenceDays={[1, 3, 5]} visitCount={156} endDate="2027-12-27" />);
    expect(row.container.textContent).toContain("Mon, Wed, Fri · 156 visits through Mon, Dec 27, 2027");
  });
});

describe("JPO-12: how later visits are paid is said one way", () => {
  const series = { isRecurring: true, recurrenceDays: [1], recurrenceWeeks: 4, dateNeeded: "2027-01-04" };

  it("at $300 a visit and up every line on Review says you tap Pay, and none says the card is charged", () => {
    const { container } = render(<CheckoutStepView form={form({ ...series, budgetNum: 300, totalCharge: 300 })} />);
    const text = container.textContent ?? "";
    expect(text).toContain("we'll ask you to tap Pay a few days before each one");
    expect(text).toContain("Visits this size aren't charged on their own");
    expect(text).not.toMatch(/each later visit is charged/);
  });

  it("under $300 the saved card is charged, as before", () => {
    const { container } = render(<CheckoutStepView form={form(series)} />);
    expect(container.textContent).toContain("each later visit is charged to it a few days ahead");
    expect(container.textContent).not.toContain("tap Pay");
  });

  it("the Repeats panel's line is true at both", () => {
    for (const budget of [80, 980.55]) {
      const { container, unmount } = picker({ budget });
      expect(container.textContent).toContain("per visit. You pay for each later visit a few days before it, not all at once.");
      expect(container.textContent).not.toMatch(/charged/);
      unmount();
    }
  });
});

describe("JPO-08: Review shows the public materials note", () => {
  it("materials for everyone, access notes marked private", () => {
    const { container } = render(<CheckoutStepView form={form({ includeMaterials: true, materialsNote: "Mower is in the shed", specialRequirements: "Side gate" })} />);
    expect(container.querySelector("[data-glance-materials]")?.textContent).toBe("MaterialsMower is in the shed");
    expect(container.querySelector("[data-glance-notes]")?.textContent).toBe("Access and parking (only your Helpr sees this)Side gate");
  });

  it("no row when the switch is off, whatever was typed", () => {
    const { container } = render(<CheckoutStepView form={form({ includeMaterials: false, materialsNote: "Old note" })} />);
    expect(container.querySelector("[data-glance-materials]")).toBeNull();
    expect(container.textContent).not.toContain("Old note");
  });
});

function Budget({ fee, custom = false, crew = false }: { fee: string; custom?: boolean; crew?: boolean }) {
  const [urgentFee, setUrgentFee] = useState(fee);
  const [customUrgentFee, setCustom] = useState(custom);
  return (
    <BudgetSection stepNumber={3} budget="80" setBudget={noop} isUrgent setIsUrgent={noop} urgentFee={urgentFee} setUrgentFee={setUrgentFee}
      customUrgentFee={customUrgentFee} setCustomUrgentFee={setCustom} budgetComplete isGroupJob={crew} helpersNeeded={3} />
  );
}

describe("JPO-06: a copied bonus shows its amount", () => {
  const box = () => document.getElementById("custom-urgent-fee") as HTMLInputElement | null;

  it("$37 is Other, with 37 in its box, and stays while it is edited to 15", () => {
    render(<Budget fee="37" />);
    expect(screen.getByRole("radio", { name: "Other" })).toHaveAttribute("aria-checked", "true");
    expect(box()?.value).toBe("37");
    fireEvent.change(box()!, { target: { value: "15" } });
    expect(box()?.value).toBe("15");
    fireEvent.change(box()!, { target: { value: "" } });
    expect(box()).not.toBeNull();
  });

  it("$10 is its own choice, with no box", () => {
    render(<Budget fee="10" />);
    expect(screen.getByRole("radio", { name: "$10" })).toHaveAttribute("aria-checked", "true");
    expect(box()).toBeNull();
  });
});

describe("JPO-27: a crew shares the bonus", () => {
  it("the price step says it is split, and one Helpr still gets it whole", () => {
    const crew = render(<Budget fee="15" crew />);
    expect(crew.container.textContent).toContain("The bonus is split between your Helprs.");
    expect(crew.container.textContent).not.toContain("gets the whole bonus");
    crew.unmount();
    expect(render(<Budget fee="15" />).container.textContent).toContain("Your Helpr gets the whole bonus.");
  });

  it("$80 plus $15 for 3 is about $31.66 each on Review", () => {
    render(<CheckoutStepView form={form({ isGroupJob: true, helpersNeeded: "3", isUrgent: true, urgentFeeNum: 15, totalCharge: 95 })} />);
    expect(screen.getByTestId("checkout-total-notes").textContent).toContain("3 Helprs, about $31.66 each");
  });
});

describe("JPO-14: the price button keeps its word", () => {
  it("the word is never truncated, and a long price goes under it on a phone", () => {
    const { container } = render(<SubmitLabel label="Review" price={120} isRecurring urgentFee={20} />);
    const root = container.querySelector("[data-submit-label]")!;
    expect(root.className).toContain("max-sm:flex-col");
    expect(root.firstElementChild?.className).not.toMatch(/truncate/);
    expect(root.textContent).toBe("Review· $120 a visit + $20 urgent");
  });

  it("a plain price stacks only under 375, and no price shows the words alone", () => {
    const { container, rerender } = render(<SubmitLabel label="Review, then pay" price={55} />);
    const root = () => container.querySelector("[data-submit-label]")!;
    expect(root().className).toContain("max-[374px]:flex-col");
    expect(root().className).not.toContain("max-sm:flex-col");
    rerender(<SubmitLabel label="Set a budget to continue" price={0} />);
    expect(root().textContent).toBe("Set a budget to continue");
  });
});
