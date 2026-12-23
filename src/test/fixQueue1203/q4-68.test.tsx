/**
 * Fix queue 12-03 Q4-68: Post a job's Review (paying to post). One test per finding, tagged with its id.
 *
 * @mutate src/components/postjob/CheckoutStep.tsx | disabled={saving \|\| uploading \|\| giftLoading \|\| underAge \|\| giftTaxTooSmall} | disabled={saving \|\| uploading \|\| !confirmed \|\| giftLoading \|\| underAge \|\| giftTaxTooSmall}
 * @mutate src/components/guarantee/FirstPostGuarantee.tsx |   return <GuaranteePromise hideHeldLine />; |   return <GuaranteePromise />;
 * @mutate src/components/postjob/CheckoutStep.tsx | : zipCode.trim() ? "postJob.tax.noteFailed" : | :
 * @mutate src/lib/i18n/enPostJob.ts |   "postJob.co.total": "Total", |   "postJob.co.total": "Estimated Total",
 * @mutate src/lib/i18n/enPostJob.ts | , at the rate for the job's address.", | . The exact rate is set by the billing address you enter at checkout.",
 * @mutate src/components/postjob/CheckoutGiftNotices.tsx | {tr("postJob.co.checkingGiftCard")} | Checking your gift card…
 * @mutate src/components/postjob/CheckoutGlanceCard.tsx |     ...(offerToHelperName !== null | ...(false
 * @mutate src/lib/seriesMoneyCopy.ts | ? wordInLang("postJob.co.seriesLaterTaxed", SERIES_LATER_VISITS_CHARGED_TAXED) | ? SERIES_LATER_VISITS_CHARGED_TAXED
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";

let mockTax: number | null = null;
vi.mock("@/hooks/useStripeSalesTax", () => ({
  useStripeSalesTax: () => ({ salesTax: mockTax, loading: false, jurisdiction: null }),
}));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));

const { CheckoutStepView } = await import("@/pages/post-job/CheckoutStepView");
const { CheckoutBudgetLine } = await import("@/components/postjob/CheckoutBudgetLine");
const { CARD_HOLD_COPY } = await import("../../../supabase/functions/_shared/cardHoldCopy");
const { PAYMENT_HELD_LINE } = await import("@/lib/guarantee/promiseCopy");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), setFormPage: vi.fn(), setCategoryGroup: vi.fn(), title: "Fix a lawn mower", description: "Won't start.",
    categoryLabel: "Auto repair", category: "auto_repair", imagePreviews: [], streetAddress: "123 Example St", city: "Delcambre",
    addrState: "LA", zipCode: "70528", dateNeeded: "2026-12-10", startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false,
    specialRequirements: "", isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isUrgent: false, urgentFeeNum: 0, budgetNum: 100, helprActivity: null, customerFeeAmount: 0, onboardingFeeAmount: 0,
    totalCharge: 100, hasGift: false, giftAppliedAmount: 0, giftCreditAmount: 0, giftLoading: false, giftUnavailable: false,
    confirmed: true, setConfirmed: vi.fn(), saveCardForFuture: false, setSaveCardForFuture: vi.fn(), saving: false,
    redirecting: false, uploading: false, uploadProgress: null, handleSubmit: vi.fn(), parish: "Vermilion", taxKind: null,
    cardHoldOn: true, isFirstPost: false, isGroupJob: false, offerToHelperId: null, offerToHelperName: "", offerResponseHours: 24,
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}
/** A plain job: an untaxed category, nothing added or taken off (F304's "You pay" card). */
const plain = { category: "lawn_care", categoryLabel: "Lawn care" };
const text = () => document.body.textContent ?? "";
const continueButton = () => screen.getAllByRole("button").find((b) => /Continue|Continuar|Siga/i.test(b.textContent ?? ""))!;

beforeEach(() => { mockTax = null; });
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("Q4-68: paying to post, Review", () => {
  it("FTU-0280 / FTU-1708: Continue is tappable with the box unticked, says what's missing and does not submit", () => {
    const form = makeForm({ ...plain, confirmed: false });
    const { rerender } = render(<CheckoutStepView form={form} />);
    const btn = continueButton();
    expect(btn).not.toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(btn);
    expect(form.handleSubmit).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Tick this box to confirm your details, then continue.");
    expect(document.getElementById("confirm-details")?.getAttribute("aria-describedby")).toBe(alert.id);
    // Ticked: the message goes and the same button submits.
    const ticked = { ...form, confirmed: true } as typeof form;
    rerender(<CheckoutStepView form={ticked} />);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(continueButton());
    expect(form.handleSubmit).toHaveBeenCalledTimes(1);
  });

  it("FTU-0280: still held while saving (the only greyed states are busy, gift loading, age, tiny gift tax)", () => {
    render(<CheckoutStepView form={makeForm({ ...plain, saving: true })} />);
    expect(screen.getAllByRole("button").find((b) => /Opening secure checkout/.test(b.textContent ?? ""))).toBeDisabled();
  });

  it("FTU-0286 / JOB-114: a first post's Review says the hold once, ending 'until you approve the work'", () => {
    // Plain job (F304): the card's hold line is the one.
    render(<CheckoutStepView form={makeForm({ ...plain, isFirstPost: true })} />);
    expect(screen.getByTestId("guarantee-promise")).toBeTruthy();
    expect(text().match(/held/gi)?.length).toBe(1);
    expect(text()).toContain("Held safely until you approve the work.");
    expect(text()).not.toMatch(/until the job('s| is) done|confirm the work is done/);
    expect(text()).toContain(CARD_HOLD_COPY.postPromiseCharge);
    cleanup();
    // A job with a breakdown (urgent bonus): the line under the button is the one.
    render(<CheckoutStepView form={makeForm({ ...plain, isFirstPost: true, isUrgent: true, urgentFeeNum: 20, totalCharge: 120 })} />);
    expect(text().match(/held/gi)?.length).toBe(1);
    expect(text()).toContain("Held safely until you approve the work.");
    expect(text()).not.toMatch(/until the job('s| is) done|confirm the work is done/);
    // Elsewhere (the price step, /book, the Stripe page) every hold line ends the same way.
    expect(PAYMENT_HELD_LINE).toMatch(/until you approve the work\.$/);
    expect(CARD_HOLD_COPY.postPromise).toMatch(/held until you approve the work\.$/);
    expect(CARD_HOLD_COPY.checkout(2500)).toMatch(/held until you approve the work\.$/);
  });

  it("JOB-105 / FTU-0274: a taxed job's figure is the Total, and the billing address is not blamed", () => {
    mockTax = 12;
    render(<CheckoutStepView form={makeForm({ isUrgent: true, urgentFeeNum: 20, totalCharge: 120 })} />);
    expect(text()).not.toMatch(/Estimated/i);
    expect(text()).toMatch(/Total\s*\$132(?!\d)/);
    expect(text()).not.toMatch(/billing address/i);
    expect(text()).toMatch(/at the rate for the job's address/);
  });

  it("JOB-105 / FTU-0297: a failed tax lookup with the ZIP there does not ask for the ZIP", () => {
    render(<CheckoutStepView form={makeForm({ zipCode: "70528" })} />);
    expect(text()).toContain("This category is taxable in Louisiana. We couldn't get the exact tax just now, so you'll see it on the next page before you pay. Tax applies to the $100 job budget.");
    expect(text()).not.toMatch(/Add your ZIP/);
    cleanup();
    render(<CheckoutStepView form={makeForm({ zipCode: "" })} />);
    expect(text()).toMatch(/Add your ZIP/);
  });

  it("JOB-107: in Spanish the pay screen's money lines carry no English", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const english = /Payment breakdown|Your charges|Job budget|Service fee|Urgent bonus|One-time|first job only|Gift applied|Estimated|Total Before|Sales tax|calculated at payment|checked the details|Tick this box|Processing|Uploading|Checking your gift|covered by your gift|gift card|\bbudget\b|\bTotal\b(?! a pagar| antes)|Held safely|taxable|billing/;
    // Taxed, urgent, first-job fee, gift not applied, box unticked and Continue pressed.
    mockTax = 12;
    const form = makeForm({ isUrgent: true, urgentFeeNum: 20, onboardingFeeAmount: 2, totalCharge: 122, giftUnavailable: true, confirmed: false });
    render(<CheckoutStepView form={form} />);
    fireEvent.click(continueButton());
    const taxed = text();
    expect(taxed).toContain("Detalle del pago");
    expect(taxed).toContain("Marque esta casilla");
    expect(taxed, taxed).not.toMatch(english);
    cleanup();
    // Tax lookup failed; a gift covering an untaxed job; uploading.
    mockTax = null;
    render(<CheckoutStepView form={makeForm({ zipCode: "70528" })} />);
    expect(text(), text()).not.toMatch(english);
    cleanup();
    render(<CheckoutStepView form={makeForm({ ...plain, hasGift: true, giftAppliedAmount: 100, giftCreditAmount: 100, totalCharge: 0 })} />);
    expect(text(), text()).not.toMatch(english);
    expect(text()).toContain("Publicar trabajo, pagado con su regalo");
    cleanup();
    render(<CheckoutStepView form={makeForm({ ...plain, uploading: true, giftLoading: true })} />);
    expect(text(), text()).not.toMatch(english);
  });

  it("JOB-107 (review 12-09): a repeating job's and a crew job's money lines carry no English in Spanish", async () => {
    // Three days a week for 2 weeks from Thu 2026-12-10: 6 visits, $40 a visit.
    const series = { ...plain, isRecurring: true, recurrenceDays: [1, 3, 5], recurrenceWeeks: 2, budgetNum: 40, totalCharge: 40 };
    const seriesEnglish = /\ba visit\b|\bvisits?\b|first visit|later visit|saved card|gift applied|sales tax|this Helpr/;
    // The lines under the Total (CheckoutBudgetLine); the glance card's schedule row is not a money line.
    const payCard = () => screen.getByTestId("checkout-total-notes").textContent ?? "";
    // English readers keep the English words.
    render(<CheckoutStepView form={makeForm(series)} />);
    expect(text()).toMatch(/a visit · \d+ visits/);
    expect(text()).toContain("The total is for the first visit; each later visit is charged to your saved card about 3 days before it.");
    cleanup();
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    // Repeating, a gift part-paying it, and a taxed category's later visits.
    mockTax = 4;
    render(<CheckoutStepView form={makeForm({ ...series, category: "auto_repair", categoryLabel: "Auto repair", hasGift: true, giftAppliedAmount: 10, giftCreditAmount: 10, totalCharge: 30 })} />);
    expect(payCard(), payCard()).not.toMatch(seriesEnglish);
    expect(payCard()).toMatch(/por visita · \d+ visitas/);
    expect(payCard()).toContain("El total es por la primera visita; cada visita siguiente, más su impuesto de venta, se cobra a su tarjeta guardada unos 3 días antes.");
    cleanup();
    mockTax = null;
    // A repeating crew job.
    render(<CheckoutStepView form={makeForm({ ...series, isGroupJob: true, helpersNeeded: "3", budgetNum: 90, totalCharge: 90 })} />);
    expect(payCard(), payCard()).toContain("por visita");
    expect(payCard(), payCard()).not.toMatch(seriesEnglish);
    expect(payCard()).toContain("3 Helprs, unos $30 cada uno");
    expect(payCard()).toContain("El total es por la primera visita; cada visita siguiente se cobra a su tarjeta guardada unos 3 días antes.");
    cleanup();
    // The series line's gift words (a caller that passes a gift), and one visit, in Spanish.
    render(<CheckoutBudgetLine budgetNum={40} totalWithTax={30} hasGift giftAppliedAmount={10} isUrgent={false} urgentFeeNum={0} onboardingFeeAmount={0} visitCount={4} />);
    expect(text(), text()).not.toMatch(seriesEnglish);
    expect(text()).toContain("$40 por visita · 4 visitas · $10 de regalo aplicado");
    cleanup();
    // FTU-0275 nit: a direct offer to a Helpr with no name reads in Spanish.
    render(<CheckoutStepView form={makeForm({ ...plain, offerToHelperId: "h-1", offerToHelperName: "", offerResponseHours: 24 })} />);
    expect(document.querySelector("[data-glance-setting='offer']")?.textContent).toContain("este Helpr · lo ve primero por 24 horas");
  });

  it("FTU-0275: a direct offer shows on Review: who gets it first, and for how long", () => {
    render(<CheckoutStepView form={makeForm({ ...plain, offerToHelperId: "h-1", offerToHelperName: "Hallie Hart", offerResponseHours: 24 })} />);
    const row = document.querySelector("[data-glance-setting='offer']");
    expect(row?.textContent).toContain("Offered to");
    expect(row?.textContent).toContain("Hallie H. · first look for 24 hours, then open to all Helprs");
    cleanup();
    render(<CheckoutStepView form={makeForm({ ...plain })} />);
    expect(document.querySelector("[data-glance-setting='offer']")).toBeNull();
  });
});
