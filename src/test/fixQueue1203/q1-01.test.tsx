/**
 * Fix queue 1203, packet Q1-01 (Jobs: paying to post, and the admin side). One test per finding, named by its id.
 * The edge half of JOB-094 (preview line set == charge line set) is src/test/fixQueue1203/q1-01.edge.test.ts.
 *
 * Red before (origin/train/ftux-1203 8afe771bb6), each measured by running this file against that tree:
 *   JOB-093  a $100 gift on a taxed $100 job said "nothing will be charged to a card", showed $0.00 and offered
 *            "Post job — covered by your gift", although create-payment sends the poster to a card checkout for the tax.
 *   JOB-094  the Review tax note and the quote left out the urgent bonus.
 *   JOB-096  closing the app's checkout sheet, or a back-forward-cache restore, left "Taking you to secure checkout" up.
 *   JOB-565  Refund Poster was hidden for a payout_pending job.
 *   JOB-605  the crew's day-before rows asked for a confirm tap that does not exist, and pass 2c alarmed the poster.
 *
 * Review round 2 (red on 9a40cce235, each measured by running this file against that commit):
 *   JOB-093  a $10 gift on a taxed $200 job said "covers most of this job"; a taxed job with a known $0 tax and a full
 *            gift offered "Post job, covered by your gift" over "You pay the $0.00 difference plus sales tax ... by
 *            card on the next page"; the untaxed gift sentences were English only, with em dashes.
 *   JOB-094  the tax note was English only for a Spanish reader.
 *   JOB-096  a sheet closed on a job that was already paid re-opened the form instead of the payment-success page.
 *
 * Review round 3 (red on 65c5a7acb9, each measured by running this file against that commit):
 *   JOB-096  the press after the sheet closed (or after a back-forward-cache restore) posted job #2 behind a second
 *            checkout instead of paying for job #1; a job paid after the sheet closed went to a second checkout on the
 *            next press; a paid sheet's close pushed payment-success a second time over the helpr:// bounce's.
 *
 * @mutate src/components/postjob/CheckoutStep.tsx |   const totalWithTax = totalCharge + (salesTax ?? 0); |   const totalWithTax = hasGift ? totalCharge : totalCharge + (salesTax ?? 0);
 * @mutate src/components/postjob/CheckoutStep.tsx |   const giftCoversEverything = hasGift && totalCharge <= 0 && !(taxableLine && salesTax !== 0); |   const giftCoversEverything = hasGift && totalCharge <= 0;
 * @mutate src/components/postjob/CheckoutStep.tsx | disabled={saving \|\| uploading \|\| giftLoading \|\| underAge \|\| giftTaxTooSmall} | disabled={saving \|\| uploading \|\| giftLoading \|\| underAge}
 * @mutate src/components/postjob/CheckoutStep.tsx |   const taxedUrgent = isUrgent && urgentFeeNum > 0 ? urgentFeeNum : 0; |   const taxedUrgent = 0;
 * @mutate src/components/postjob/CheckoutStep.tsx |                     {taxableLine && !giftCoversEverything ? ( |                     {taxableLine ? (
 * @mutate src/components/postjob/CheckoutStep.tsx | tr("postJob.gift.taxPartial2", { | tr("postJob.gift.partial", {
 * @mutate src/components/postjob/CheckoutStep.tsx |                       tr("postJob.gift.partial", { gift: |                       tr("postJob.gift.taxPartial2", { amount: "$0", gift:
 * @mutate src/components/postjob/CheckoutStep.tsx | {tr("postJob.tax.noteLabor", { work: taxedWorkWords, what: taxedWhat })} | {taxedWorkWords} is taxable labor in Louisiana, so tax applies to the {taxedWhat}.
 * @mutate src/pages/post-job/useJobSubmit.ts |       if (outcome === "paid") goToPaidJob(jobId); |       if (outcome !== "paid") goToPaidJob(jobId);
 * @mutate src/pages/post-job/useJobSubmit.ts |   usePageRestored(backFromCheckout); |
 * @mutate src/pages/post-job/useJobSubmit.ts |     setRedirecting(false);\n    setSaving(false);\n    submittingRef.current = false;\n    // JOB-096 review |     setSaving(false);\n    submittingRef.current = false;\n    // JOB-096 review
 * @mutate src/pages/post-job/useJobSubmit.ts |     if (handedOffRef.current) attemptRef.current = handedOffRef.current; |
 * @mutate src/pages/post-job/useJobSubmit.ts |     if (prior?.jobId && prior === handedOffRef.current && (await leftCheckoutOutcome(prior.jobId)) === "paid") { |     if (false) {
 * @mutate src/pages/post-job/useJobSubmit.ts |     if (how === "link") return; |
 * @mutate src/pages/post-job/checkoutCancelReturn.ts |   if (already) return already; |
 * @mutate src/pages/post-job/usePostJobForm.ts |       if (!window.location.pathname.startsWith("/post-job")) return; |
 * @mutate src/components/admin/adminJobs/JobDetailDialog.tsx |                   detailJob.payment_status === "payout_pending") && ( |                   false) && (
 * @mutate supabase/migrations/20261217110330_dayof_ask_says_today.sql | format('"%s" starts %s. Nothing to confirm. Just tap I''m on my way when you leave.', rec.title, v_when), | format('"%s" starts %s — tap to confirm you''re still on. One tap keeps your spot on the crew.', rec.title, v_when),
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import type { Job } from "@/components/admin/adminJobs/types";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

// ── mocks ───────────────────────────────────────────────────────────────────
let mockTax: number | null = null;
/** payment_status every jobs read answers with (undefined = the column is not in the row, as before). */
let mockPaymentStatus: string | undefined;
const taxCalls: unknown[][] = [];
/** Every jobs INSERT, and the job id of every create-payment call (JOB-096 review: one job, one checkout per job). */
const jobInserts: unknown[] = [];
const paidJobIds: string[] = [];
/** What create-payment expire_checkout answers (the server read Stripe), and the jobs it was asked about. */
let expireAnswer: { paid?: boolean; expired?: boolean } | null = null;
const expireAsks: string[] = [];
let expireGate: Promise<void> | null = null;
vi.mock("@/hooks/useStripeSalesTax", () => ({
  useStripeSalesTax: (...args: unknown[]) => {
    taxCalls.push(args);
    return { salesTax: mockTax, loading: false, jurisdiction: null };
  },
}));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/integrations/supabase/client", () => {
  let n = 0;
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const k of ["insert", "update", "delete", "select", "eq", "not", "is", "in", "order", "limit"]) c[k] = () => c;
    c.insert = (row: unknown) => { if (table === "jobs") jobInserts.push(row); return c; };
    const res = () => ({ data: { id: `job-${++n}`, idv_status: "verified", payment_status: mockPaymentStatus }, error: null, count: 0 });
    c.single = async () => res();
    c.maybeSingle = async () => res();
    c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(res()).then(ok, bad);
    return c;
  };
  return {
    supabase: {
      from: (table: string) => chain(table),
      auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
      functions: {
        invoke: async (_fn: string, { body }: { body: { jobId: string; action?: string } }) => {
          // The ask about a checkout the poster left (expire_checkout). null: the server can't be reached.
          if (body.action === "expire_checkout") {
            expireAsks.push(body.jobId);
            await expireGate;
            return expireAnswer ? { data: expireAnswer, error: null } : { data: null, error: new Error("offline") };
          }
          paidJobIds.push(body.jobId);
          return { data: { url: `https://checkout.stripe.com/c/${body.jobId}` }, error: null };
        },
      },
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/requireOnline", () => ({ requireOnline: () => true }));
vi.mock("@/hooks/useImpersonation", () => ({ assertWritable: () => true }));
vi.mock("@/lib/geocode", () => ({ geocodeAddress: async () => null, geocodeJobAddress: async () => null, composeJobAddress: () => "" }));
vi.mock("@/pages/post-job/firstPostConfetti", () => ({ maybeFireFirstPostConfetti: async () => {} }));
vi.mock("@/hooks/useNotificationPermissionPrompt", () => ({ recordJobActionForPermissionPrompt: vi.fn() }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/storageCleanup", () => ({ removeJobPhotos: async () => {} }));

import { CheckoutStepView } from "@/pages/post-job/CheckoutStepView";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { safeStorage } from "@/lib/safeStorage";
import { DRAFT_CHECKOUT_JOB_KEY } from "@/hooks/useDraftJob";
import { useJobSubmit, type UseJobSubmitParams } from "@/pages/post-job/useJobSubmit";
import { JobDetailDialog } from "@/components/admin/adminJobs/JobDetailDialog";
import { RefundJobDialog } from "@/components/admin/adminJobs/RefundJobDialog";

// ── Post a job Review screen ────────────────────────────────────────────────
function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), title: "Fix a lawn mower", description: "Won't start.", categoryLabel: "Auto repair", category: "auto_repair",
    imagePreviews: [], streetAddress: "123 Example St", city: "Delcambre", addrState: "LA", zipCode: "70528", dateNeeded: "2026-12-10",
    startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false, specialRequirements: "", isRecurring: false,
    recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0, isUrgent: false, urgentFeeNum: 0,
    budgetNum: 100, helprActivity: null, customerFeeAmount: 0, onboardingFeeAmount: 0, totalCharge: 100, hasGift: false,
    giftAppliedAmount: 0, giftCreditAmount: 0, giftLoading: false, giftUnavailable: false, confirmed: true, setConfirmed: vi.fn(),
    saveCardForFuture: false, setSaveCardForFuture: vi.fn(), saving: false, redirecting: false, uploading: false,
    uploadProgress: null, handleSubmit: vi.fn(), parish: "Vermilion", taxKind: null,
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}
const giftCovers = { hasGift: true, giftAppliedAmount: 100, giftCreditAmount: 100, totalCharge: 0 };

/** The last call's arguments (the app's lib has no Array.prototype.at). */
const lastCall = (fn: unknown) => { const c = vi.mocked(fn as (...a: unknown[]) => unknown).mock.calls; return c[c.length - 1]; };

describe("Q1-01: paying to post", () => {
  beforeEach(() => {
    mockTax = null;
    taxCalls.length = 0;
  });

  it("JOB-093: a gift on a taxed job shows the tax, says the card pays it, and never says nothing is charged", () => {
    mockTax = 10;
    render(<CheckoutStepView form={makeForm(giftCovers)} />);
    const page = document.body.textContent ?? "";
    expect(screen.getByTestId("gift-sales-tax").textContent).toContain("$10");
    expect(page).not.toMatch(/nothing will be charged to a card/i);
    expect(page).not.toMatch(/Nothing is charged to a card/i);
    expect(page).not.toMatch(/no sales tax on a gifted job/i);
    expect(page).not.toMatch(/covered by your gift/i);
    expect(page).toContain("The sales tax on the $100 job is paid by card on the next page.");
    // The Total is the tax the card pays, not $0.00.
    expect(page).toMatch(/Total\s*\$10(?!\d)/);
    expect(screen.getByRole("button", { name: /Continue to secure checkout/i })).not.toBeDisabled();
  });

  it("JOB-093: a partial gift on a taxed job pays the difference plus the tax", () => {
    mockTax = 10;
    render(<CheckoutStepView form={makeForm({ hasGift: true, giftAppliedAmount: 60, giftCreditAmount: 60, totalCharge: 40 })} />);
    const page = document.body.textContent ?? "";
    expect(page).toMatch(/Total\s*\$50(?!\d)/);
    expect(page).toContain("You pay the $40 difference plus sales tax on the $100 job, by card on the next page.");
  });

  it("JOB-093: a tax under Stripe's $0.50 minimum is said on Review and holds the button (redeem_gift_card refuses it)", () => {
    mockTax = 0.3;
    render(<CheckoutStepView form={makeForm({ ...giftCovers, budgetNum: 3 })} />);
    expect(document.body.textContent).toContain("This job's sales tax is too small to charge by card");
    expect(screen.getByRole("button", { name: /Continue to secure checkout/i })).toBeDisabled();
  });

  it("JOB-093: an untaxed gift job is still covered in full with nothing on a card", () => {
    mockTax = 0;
    render(<CheckoutStepView form={makeForm({ ...giftCovers, category: "cleaning", categoryLabel: "Cleaning" })} />);
    expect(screen.queryByTestId("gift-sales-tax")).toBeNull();
    expect(document.body.textContent).toContain("Your gift covers this job in full. Nothing is charged to a card.");
    expect(document.body.textContent).not.toContain("\u2014");
    expect(screen.getByRole("button", { name: /Post job, covered by your gift/i })).toBeTruthy();
  });

  it("JOB-093: a small partial gift on a taxed job says it covers part of the job, never most", () => {
    mockTax = 20;
    render(<CheckoutStepView form={makeForm({ budgetNum: 200, hasGift: true, giftAppliedAmount: 10, giftCreditAmount: 10, totalCharge: 190 })} />);
    const page = document.body.textContent ?? "";
    expect(page).not.toMatch(/covers most/i);
    expect(page).toContain("Your $10 gift covers part of this job. You pay the $190 difference plus sales tax on the $200 job, by card on the next page.");
  });

  it("JOB-093: a taxed job whose tax comes back a known $0 and a full gift says covered in full, the same as its button", () => {
    mockTax = 0;
    render(<CheckoutStepView form={makeForm(giftCovers)} />);
    const page = document.body.textContent ?? "";
    expect(screen.getByRole("button", { name: /Post job, covered by your gift/i })).toBeTruthy();
    expect(page).not.toMatch(/by card on the next page/i);
    expect(page).toContain("Your gift covers this job in full. Nothing is charged to a card.");
  });

  it("JOB-093: an untaxed partial gift says what the card pays, with no tax-free-gift claim and no em dash", () => {
    mockTax = 0;
    render(<CheckoutStepView form={makeForm({ category: "cleaning", categoryLabel: "Cleaning", hasGift: true, giftAppliedAmount: 10, giftCreditAmount: 10, totalCharge: 90 })} />);
    const page = document.body.textContent ?? "";
    expect(page).toContain("Your $10 gift covers part of this job. You pay the $90 difference by card on the next page.");
    expect(page).not.toMatch(/gifted job|covers most/i);
    expect(page).not.toContain("\u2014");
  });

  it("JOB-093/JOB-094: a Spanish reader gets the gift and tax sentences in Spanish", async () => {
    mockTax = 12;
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    try {
      await act(async () => { setLang("es"); await ensureLangLoaded(); });
      const { unmount } = render(<CheckoutStepView form={makeForm({ isUrgent: true, urgentFeeNum: 20, totalCharge: 120 })} />);
      expect(document.body.textContent).toContain("total de $120 (el presupuesto del trabajo y el bono urgente)");
      expect(document.body.textContent).not.toContain("taxable labor in Louisiana");
      unmount();
      render(<CheckoutStepView form={makeForm({ category: "cleaning", categoryLabel: "Cleaning", hasGift: true, giftAppliedAmount: 10, giftCreditAmount: 10, totalCharge: 90 })} />);
      expect(document.body.textContent).toContain("Su regalo de $10 cubre parte de este trabajo.");
    } finally {
      __resetLangForTests();
    }
  });

  it("JOB-094: a taxed urgent job asks the quote for the bonus as its own line and names it in the tax note", () => {
    render(<CheckoutStepView form={makeForm({ isUrgent: true, urgentFeeNum: 20, totalCharge: 120 })} />);
    // (budget, category, zip, taxKind, urgent, serviceFee): the bonus is taxed like labor (Q1843), on its own line.
    expect(taxCalls[taxCalls.length - 1]).toEqual([100, "auto_repair", "70528", null, 20, 0]);
    expect(screen.getByText(/tax applies to the/i).textContent).toContain("$120 (the job budget and urgent bonus)");
  });

  it("JOB-094: with the tax known, the Total includes the bonus's tax (what Stripe charges)", () => {
    mockTax = 12;
    render(<CheckoutStepView form={makeForm({ isUrgent: true, urgentFeeNum: 20, totalCharge: 120 })} />);
    // Q4-68 (JOB-105 / FTU-0274): the figure is exact, so the label is "Total", not "Estimated Total".
    expect(document.body.textContent).toMatch(/Total\s*\$132(?!\d)/);
    expect(screen.getByText(/so tax applies to the/i).textContent).toContain("$120 (the job budget and urgent bonus)");
  });
});

// ── the checkout hand-off and return ────────────────────────────────────────
function submitParams(over: Partial<UseJobSubmitParams> = {}): UseJobSubmitParams {
  return {
    saving: false, setSaving: vi.fn(), setRedirecting: vi.fn(), setStep: vi.fn(), setConfirmed: vi.fn(), flushDraft: vi.fn(),
    title: "Mow the back lawn", description: "Front and back, bagging clippings.", category: "lawn_care",
    streetAddress: "1 Main St", city: "Baton Rouge", addrState: "LA", zipCode: "70801", parish: "East Baton Rouge",
    dateNeeded: jobLocalDateISO(10), startTime: "09:00", isFlexibleSchedule: false, estimatedHours: "2", budget: "80",
    specialRequirements: "", isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [],
    recurrenceWeeks: 0, isGroupJob: false, helpersNeeded: "1", isUrgent: false, urgentFee: "", salesTaxRate: 0,
    offerToHelperId: null, offerResponseHours: 24, credentialTier: 0, requirePhotoProof: true, includeMaterials: false,
    materialsNote: "", saveCardForFuture: false, giftCardId: null,
    uploadAndAttachPhotos: async () => {}, uploadAndAttachScopeVideo: async () => {},
    ...over,
  };
}

describe("Q1-01: back from checkout", () => {
  beforeEach(() => {
    vi.mocked(openExternalUrl).mockClear();
    safeStorage.removeItem("helpr_last_job_submit");
    // FTU-1700: an earlier test's draft job would be closed (expire_checkout) before this test's first post.
    safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY);
    jobInserts.length = 0;
    paidJobIds.length = 0;
    mockPaymentStatus = undefined;
    expireAnswer = null;
    expireAsks.length = 0;
    expireGate = null;
  });
  /** Lets the ask the sheet's close starts settle. */
  const settle = () => new Promise<void>((r) => { setTimeout(r, 0); });

  it("IPH-01: Done on a page Stripe says is paid goes to payment-success though the job row still reads unpaid (no webhook yet)", async () => {
    const goToPaidJob = vi.fn();
    const { result } = renderHook(() => useJobSubmit(submitParams({ goToPaidJob })));
    await act(async () => { await result.current.handleSubmit(); });
    mockPaymentStatus = "unpaid";
    expireAnswer = { paid: true };
    await act(async () => { vi.mocked(openExternalUrl).mock.calls[0][1]!("closed"); await settle(); });
    expect(expireAsks).toEqual([paidJobIds[0]]);
    expect(goToPaidJob).toHaveBeenCalledWith(paidJobIds[0]);
    expect(paidJobIds, "a second checkout was opened for a paid job").toHaveLength(1);
  });

  it.each([[{ expired: true }, "expired"], [null, "unknown"]] as const)("IPH-01: Done on an unpaid page (%j) frees the form at once and says %s", async (answer, said) => {
    const goToPaidJob = vi.fn();
    const onLeftCheckout = vi.fn();
    const p = submitParams({ goToPaidJob, onLeftCheckout });
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    mockPaymentStatus = "unpaid";
    expireAnswer = answer;
    act(() => { vi.mocked(openExternalUrl).mock.calls[0][1]!("closed"); });
    expect(lastCall(p.setRedirecting), "the wait stays up until the server answers").toEqual([false]);
    await act(settle);
    expect(onLeftCheckout).toHaveBeenCalledWith(said);
    expect(goToPaidJob).not.toHaveBeenCalled();
  });

  it("IPH-01: Stripe's own way back frees the form and leaves the navigation to the link", async () => {
    const goToPaidJob = vi.fn();
    const p = submitParams({ goToPaidJob });
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    mockPaymentStatus = "escrow";
    expireAnswer = { paid: true };
    await act(async () => { vi.mocked(openExternalUrl).mock.calls[0][1]!("link"); await settle(); });
    expect(lastCall(p.setRedirecting)).toEqual([false]);
    expect(goToPaidJob).not.toHaveBeenCalled();
    expect(expireAsks).toEqual([]);
  });

  it("IPH-01: Pay pressed while the first ask is still out waits for it, so a late ask never closes the new page", async () => {
    const { result } = renderHook(() => useJobSubmit(submitParams()));
    await act(async () => { await result.current.handleSubmit(); });
    mockPaymentStatus = "unpaid";
    expireAnswer = { expired: true };
    safeStorage.removeItem("helpr_last_job_submit");
    let answer: () => void = () => {};
    expireGate = new Promise<void>((r) => { answer = r; });
    let press: Promise<void> = Promise.resolve();
    await act(async () => {
      vi.mocked(openExternalUrl).mock.calls[0][1]!("closed");
      press = result.current.handleSubmit();
      await settle();
    });
    expect(paidJobIds, "a new page was opened while the old one was still being closed").toHaveLength(1);
    await act(async () => { answer(); await press; });
    expect(paidJobIds).toHaveLength(2);
    expect(expireAsks, "a second ask was out while the first was").toHaveLength(1);
  });

  it("JOB-096: closing the app's checkout sheet takes the overlay down, and the next press pays for the SAME job", async () => {
    const p = submitParams();
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    expect(openExternalUrl).toHaveBeenCalledTimes(1);
    expect(jobInserts).toHaveLength(1);
    expect(paidJobIds).toHaveLength(1);
    expect(lastCall(p.setRedirecting)).toEqual([true]);
    const onReturn = vi.mocked(openExternalUrl).mock.calls[0][1];
    expect(typeof onReturn, "the hand-off passes no return callback, so nothing clears the overlay").toBe("function");
    await act(async () => { onReturn!("closed"); await settle(); });
    expect(lastCall(p.setRedirecting)).toEqual([false]);
    expect(lastCall(p.setSaving)).toEqual([false]);
    expect(lastCall(p.setConfirmed)).toEqual([false]);
    // The double-press guard is released: a second press reaches checkout again, for job #1, with no second job.
    safeStorage.removeItem("helpr_last_job_submit");
    await act(async () => { await result.current.handleSubmit(); });
    expect(openExternalUrl).toHaveBeenCalledTimes(2);
    expect(jobInserts, "the press after the sheet closed posted a second job").toHaveLength(1);
    expect(paidJobIds).toEqual([paidJobIds[0], paidJobIds[0]]);
  });

  it("JOB-096: a sheet closed on a job that is already paid goes to its payment-success page, not back to the form", async () => {
    const goToPaidJob = vi.fn();
    const p = submitParams({ goToPaidJob });
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    const url = String(vi.mocked(openExternalUrl).mock.calls[0][0]);
    const jobId = url.slice(url.lastIndexOf("/") + 1);
    const onReturn = vi.mocked(openExternalUrl).mock.calls[0][1];
    // Unpaid: the form re-opens and nothing navigates.
    mockPaymentStatus = "unpaid";
    await act(async () => { onReturn!("closed"); await settle(); });
    expect(goToPaidJob).not.toHaveBeenCalled();
    // Paid (the webhook moved it to escrow before the poster tapped Done).
    mockPaymentStatus = "escrow";
    await act(async () => { onReturn!("closed"); await settle(); });
    expect(goToPaidJob).toHaveBeenCalledTimes(1);
    expect(goToPaidJob).toHaveBeenCalledWith(jobId);
  });

  it("JOB-096: the webhook lands after the sheet closed unpaid; the next press goes to payment-success, no second job or checkout", async () => {
    const goToPaidJob = vi.fn();
    const p = submitParams({ goToPaidJob });
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    const jobId = paidJobIds[0];
    const onReturn = vi.mocked(openExternalUrl).mock.calls[0][1];
    mockPaymentStatus = "unpaid";
    await act(async () => { onReturn!("closed"); await settle(); });
    expect(goToPaidJob).not.toHaveBeenCalled();
    mockPaymentStatus = "escrow";
    safeStorage.removeItem("helpr_last_job_submit");
    await act(async () => { await result.current.handleSubmit(); });
    expect(goToPaidJob).toHaveBeenCalledWith(jobId);
    expect(jobInserts).toHaveLength(1);
    expect(paidJobIds).toEqual([jobId]);
    expect(openExternalUrl).toHaveBeenCalledTimes(1);
    expect(lastCall(p.setSaving)).toEqual([false]);
  });

  it("JOB-096: a back-forward-cache restore (pageshow, persisted) takes the overlay down, and the next press pays for the same job", async () => {
    const p = submitParams();
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    vi.mocked(p.setRedirecting).mockClear();
    const show = (persisted: boolean) => {
      const e = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(e, "persisted", { value: persisted });
      act(() => { window.dispatchEvent(e); });
    };
    show(false);
    expect(p.setRedirecting).not.toHaveBeenCalled();
    show(true);
    expect(lastCall(p.setRedirecting)).toEqual([false]);
    expect(lastCall(p.setSaving)).toEqual([false]);
    safeStorage.removeItem("helpr_last_job_submit");
    await act(async () => { await result.current.handleSubmit(); });
    expect(jobInserts, "the press after Back posted a second job").toHaveLength(1);
    expect(paidJobIds).toEqual([paidJobIds[0], paidJobIds[0]]);
  });

  it("JOB-096: a paid sheet's close does not push payment-success again when the helpr:// bounce already opened it", () => {
    const src = blankComments(readFileSync("src/pages/post-job/usePostJobForm.ts", "utf8"));
    const at = src.indexOf("goToPaidJob:");
    expect(at).toBeGreaterThan(-1);
    const body = src.slice(at, src.indexOf("},", at));
    // IPH-01: only from Post a Job itself, so neither payment-success nor any other screen is taken away.
    expect(body).toContain('if (!window.location.pathname.startsWith("/post-job")) return;');
    expect(body).toContain("{ replace: true }");
  });
});

// ── Admin -> Jobs ───────────────────────────────────────────────────────────
const adminJob = (over: Partial<Job> = {}) =>
  ({
    id: "job-1", title: "Mow the yard", description: "d", category: "yard_work", status: "completed",
    payment_status: "payout_pending", budget: 40, location: "Baton Rouge", date_needed: jobLocalDateISO(-2),
    helper_id: "h-1", created_at: "2026-11-01T00:00:00Z", ...over,
  }) as unknown as Job;
const dialogProps = (detailJob: Job, onOpenRefund = vi.fn()) => ({
  detailJob, deleteOpen: false, jobFlags: new Map(), resolvedFlags: new Set<string>(), posterName: "P", helperName: "H",
  onClose: vi.fn(), onReopenFlag: vi.fn(), onMarkFlagResolved: vi.fn(), onOpenDelete: vi.fn(), onOpenOverride: vi.fn(), onOpenRefund,
});

describe("Q1-01: admin refunds", () => {
  it("JOB-565: a payout_pending job offers Refund Poster (it opens the refund that sends admin_refund_general); a disputed one does not", () => {
    const open = vi.fn();
    const { unmount } = render(<JobDetailDialog {...dialogProps(adminJob(), open)} />);
    fireEvent.click(screen.getByRole("button", { name: /Refund Poster/ }));
    expect(open).toHaveBeenCalledTimes(1);
    unmount();
    render(<JobDetailDialog {...dialogProps(adminJob({ status: "disputed" } as Partial<Job>))} />);
    expect(screen.queryByRole("button", { name: /Refund Poster/ })).toBeNull();
  });

  it("JOB-565: the refund dialog says the payout is not sent yet and a full refund cancels it", () => {
    render(
      <RefundJobDialog open detailJob={adminJob()} refundReason="" refundAmount="" refunding={false} payoutMoved={false} refundQuote={{ quote: null, error: null, reload: vi.fn() }}
        onOpenChange={vi.fn()} onReasonChange={vi.fn()} onAmountChange={vi.fn()} onCancel={vi.fn()} onConfirm={vi.fn()} />,
    );
    expect(screen.getByTestId("refund-payout-pending").textContent).toBe("Payout not sent yet. A full refund cancels it.");
    expect(screen.queryByText(/Money already paid out/)).toBeNull();
  });

  // 2026-12-27: a finished first visit stays completed when refunded, so its series goes on.
  // @mutate src/components/admin/adminJobs/RefundJobDialog.tsx | detailJob.parent_job_id \|\| detailJob.status === "completed" | detailJob.parent_job_id
  // @mutate src/components/admin/adminJobs/RefundJobDialog.tsx | {!paidOut && detailJob && isSeriesJob(detailJob) && ( | {false && detailJob && (
  it("a repeating job's refund says whether the later visits go on", () => {
    const note = (over: Partial<Job>) => {
      const { unmount } = render(
        <RefundJobDialog open detailJob={adminJob(over)} refundReason="" refundAmount="" refunding={false} payoutMoved={false}
          refundQuote={{ quote: null, error: null, reload: vi.fn() }}
          onOpenChange={vi.fn()} onReasonChange={vi.fn()} onAmountChange={vi.fn()} onCancel={vi.fn()} onConfirm={vi.fn()} />,
      );
      const text = screen.queryByTestId("refund-series-note")?.textContent ?? null;
      unmount();
      return text;
    };
    expect(note({})).toBeNull();
    expect(note({ recurrence_days: [1] } as Partial<Job>)).toContain("later visits still get booked and charged");
    expect(note({ parent_job_id: "job-0", status: "accepted" } as Partial<Job>)).toContain("later visits still get booked and charged");
    expect(note({ recurrence_days: [1], status: "accepted" } as Partial<Job>)).toContain("ends the series");
  });
});

// ── crew day-before reminders (newest definition of the sweep) ──────────────
describe("Q1-01: crew day-before reminders", () => {
  const defs = effectiveDefs("supabase/migrations");
  const sweep = blankSqlComments(defs.get("sweep_dayof_confirm_reminders")?.stmt ?? "");
  const p1c = sweep.slice(sweep.indexOf("j.is_group_job IS TRUE"), sweep.indexOf("j.dayof_unanswered_poster_alert_sent_at IS NULL"));

  it("JOB-605: the crew's rows are a heads-up with no confirm ask, and no crew poster is told the crew hasn't confirmed", () => {
    expect(sweep.length).toBeGreaterThan(500);
    expect(p1c.length).toBeGreaterThan(200);
    expect(p1c).toContain("'Your crew job is tomorrow'");
    expect(p1c).toContain(`'"%s" starts %s. Nothing to confirm. Just tap I''m on my way when you leave.', rec.title, v_when)`);
    expect(p1c).toContain("'Your crew comes tomorrow'");
    expect(p1c).toContain(`'"%s" starts %s. You''ll see each Helpr on the job as they head out and arrive.', rec.title, v_when)`);
    expect(p1c).not.toMatch(/tap to confirm|keeps your spot|Still on for tomorrow/);
    // Pass 2c is gone: the only T-12h alert left is the single booking's.
    expect(sweep).not.toMatch(/crew Helprs? hasn''t confirmed|crew Helprs haven''t confirmed|not everyone on the crew/);
    expect(sweep.match(/dayof_unanswered_poster_alert_sent_at IS NULL/g)?.length).toBe(1);
    // Never trim a Helpr reminder: each member still gets one row per job, in the 24-hour window, once (the stamp).
    expect(p1c).toContain("BETWEEN NOW() AND NOW() + INTERVAL '24 hours'");
    expect(p1c).toContain("UPDATE public.jobs SET dayof_confirm_reminder_sent_at = NOW() WHERE id = rec.id;");
  });

  it("JOB-605: both new titles are always-on job reminders, worded in English and Spanish", () => {
    // The newest migration that registers the 'dayof_crew' title (20261203154839 today), found by content: that file's
    // sweep_dayof_confirm_reminders was since restated (20261203192005), so it is not pinned by name.
    const regFile = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort().reverse()
      .find((f) => blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8")).includes("('dayof_crew',"));
    expect(regFile).toBeTruthy();
    const mig = blankSqlComments(readFileSync(`supabase/migrations/${regFile}`, "utf8"));
    expect(mig).toMatch(/\('dayof_crew',\s+'Your crew job is tomorrow',[^)]*true, NULL, 'job_update', 'Your crew job is tomorrow'/);
    expect(mig).toMatch(/\('dayof_crew_poster',\s+'Your crew comes tomorrow',[^)]*true, NULL, 'job_update', 'Your crew comes tomorrow'/);
    const es = readFileSync("supabase/functions/_shared/noticeEs.ts", "utf8");
    for (const t of ["Your crew job is tomorrow", "Your crew comes tomorrow", "Nothing to confirm. Just tap I\\'m on my way when you leave.",
      "You\\'ll see each Helpr on the job as they head out and arrive."]) expect(es, t).toContain(t);
  });
});
