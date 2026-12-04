/**
 * Fix queue 1203, packet Q1-01 (edge half). JOB-094 (deep audit 12-03): the Review screen's tax preview (calculate-tax)
 * priced the labor line alone, while create-payment's figureJobSiteTax also taxes the urgent bonus (Q1843) as its own
 * line with the labor's code, so a taxed urgent job was shown less than Stripe charged.
 *
 * Parity: the REAL calculate-tax and the REAL create-payment (both through the edge harness) send Stripe Tax the same
 * line set (reference, amount, tax code) for the same job: budget plus urgent bonus.
 *
 * Red before (origin/train/ftux-1203 8afe771bb6): calculate-tax sent [["labor", 10000]] against create-payment's
 * [["labor", 10000], ["urgent_bonus", 2000]].
 *
 * @mutate supabase/functions/calculate-tax/index.ts | ...(urgentCents > 0 ? [{ amount: urgentCents, reference: "urgent_bonus", | ...(false ? [{ amount: urgentCents, reference: "urgent_bonus",
 * @mutate supabase/functions/calculate-tax/index.ts | ...(serviceFeeCents > 0 ? [{ amount: serviceFeeCents, reference: "service_fee", | ...(false ? [{ amount: serviceFeeCents, reference: "service_fee",
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { PAYABLE_CONNECT_ACCOUNT, resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { TAXABLE_LABOR_TAX_CODE } from "../../../supabase/functions/_shared/salesTax";

type CalcLine = { reference: string; amount: number; tax_code: string; tax_behavior: string };
const lineSet = (lines: CalcLine[]) => lines.map((l) => [l.reference, l.amount, l.tax_code, l.tax_behavior]);

function env() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    PUBLISHABLE_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
}

async function chargeLines(job: { category: string; budget: number; urgent_fee: number }): Promise<CalcLine[]> {
  const poster = { id: "poster-1", email: "poster@test.com" };
  scenario.authUser = poster;
  stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
  scenario.reads.jobs = {
    rows: [{ id: "job-1", customer_id: poster.id, title: "Urgent job", payment_status: "unpaid", is_urgent: true, zip_code: "70503", ...job }],
  };
  scenario.reads.platform_settings = { rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 200 }] };
  scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true, subscription_tier: "pro" }] };
  stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_new", url: "https://checkout.stripe.test/cs_new" });
  stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_u", tax_amount_exclusive: 1380 });
  env();
  const fn = await loadEdgeFunction("create-payment");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer t" }, body: { action: "escrow", jobId: "job-1" } }));
  expect(res.status).toBe(200);
  return stripeMock.tax.calculations.create.mock.calls[0][0].line_items as CalcLine[];
}

async function previewLines(body: Record<string, unknown>): Promise<CalcLine[]> {
  scenario.authUser = { id: "poster-1", email: "poster@test.com" };
  stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_p", tax_amount_exclusive: 1380, amount_total: 13_380, line_items: { data: [] } });
  env();
  const fn = await loadEdgeFunction("calculate-tax");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body: { zip: "70503", state: "LA", ...body } }));
  expect(res.status).toBe(200);
  expect(JSON.parse(await res.text()).taxCents).toBe(1380);
  return stripeMock.tax.calculations.create.mock.calls[0][0].line_items as CalcLine[];
}

describe("Q1-01 edge: the Review tax preview prices the lines the charge prices", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
  });

  it("JOB-094: a taxed $100 job with a $20 urgent bonus: calculate-tax's line set equals figureJobSiteTax's", async () => {
    const charged = await chargeLines({ category: "auto_repair", budget: 100, urgent_fee: 20 });
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    // What useStripeSalesTax sends for this job from CheckoutStep (budget, and the bonus as its own field).
    const previewed = await previewLines({ budget: 100, urgent: 20, category: "auto_repair" });
    expect(charged.length).toBe(2);
    expect(lineSet(previewed)).toEqual(lineSet(charged));
    expect(lineSet(previewed)).toEqual([
      ["labor", 10_000, TAXABLE_LABOR_TAX_CODE, "exclusive"],
      ["urgent_bonus", 2_000, TAXABLE_LABOR_TAX_CODE, "exclusive"],
    ]);
  });

  it("JOB-094: a poster-fee job's taxed service fee is its own line, as figureJobSiteTax prices it; a plain job is the labor alone", async () => {
    const withFee = await previewLines({ budget: 100, serviceFee: 6.5, category: "auto_repair" });
    expect(lineSet(withFee)).toEqual([
      ["labor", 10_000, TAXABLE_LABOR_TAX_CODE, "exclusive"],
      ["service_fee", 650, TAXABLE_LABOR_TAX_CODE, "exclusive"],
    ]);
    resetStripeMock();
    const plain = await previewLines({ budget: 100, category: "auto_repair" });
    expect(lineSet(plain)).toEqual([["labor", 10_000, TAXABLE_LABOR_TAX_CODE, "exclusive"]]);
  });
});
