/**
 * Every Stripe line item carries a tax code, from ONE place (ME-043).
 *
 * The finding: an `assembly` job (a category our own rule taxes) billed to a
 * Baton Rouge address came back Tax $0.00 on the Stripe test account, and
 * nothing in the app could tell that apart from the correct $0 on an exempt
 * job. Which half of that is Stripe configuration (a Louisiana registration)
 * and which is classification (the labor tax code) is the CPA review on
 * docs/OPEN.md Q374. The code-side CLASS this guards:
 *
 *   1. every `product_data` in supabase/functions carries a `tax_code`, and
 *      every Stripe Tax calculation line does too. A line with none takes the
 *      account's default code, which is a dashboard setting, not a decision;
 *   2. no `txcd_` literal outside _shared/salesTax.ts, so the CPA answer is a
 *      one-line change instead of a hunt through three functions;
 *   3. every function that turns on `automatic_tax` saves the address Checkout
 *      collects (`customer_update.address = "auto"`) and pins `tax_behavior`
 *      on every price. Without the first, an existing Stripe Customer with no
 *      address makes Stripe refuse the session (`customer_tax_location_invalid`,
 *      proved on create-pro-checkout 2026-09-06); boost, gift card and
 *      background check were all still missing it;
 *   4. every real job category maps to a code: the taxable ones to the taxable
 *      labor code, every other one to Nontaxable;
 *   5. the webhook's "taxable but $0 in Louisiana" signal fires on exactly that
 *      case, and stripe-webhook calls it;
 *   6. the taxable labor code is one live Stripe Tax actually TAXES in
 *      Louisiana. "General - Services" is exempt there, so every assembly and
 *      handyman checkout collected $0 with the registration active (Q1578,
 *      2026-10-12). A code joins LA_TAXED_LABOR_CODES only with the live
 *      calculation that showed it standard_rated in Louisiana.
 *
 * @mutate supabase/functions/_shared/salesTax.ts | export const TAXABLE_LABOR_TAX_CODE = "txcd_20080005"; | export const TAXABLE_LABOR_TAX_CODE = "txcd_20030000";
 * @mutate supabase/functions/create-bgc-payment/index.ts |       customer_update: { address: "auto" as const },\n | \n
 * @mutate supabase/functions/create-payment/index.ts | : ""}, for "${job.title}".`, tax_code: NONTAXABLE_TAX_CODE }, | : ""}, for "${job.title}".` },
 * @mutate supabase/functions/calculate-tax/index.ts | tax_code: laborTaxCode(category, taxKind), | tax_code: "txcd_20030000",
 * @mutate supabase/functions/create-gift-card-checkout/index.ts |           tax_behavior: "exclusive",\n | \n
 * @mutate supabase/functions/_shared/salesTax.ts |   if (TAXABLE_CATEGORIES.has(category ?? "")) return TAXABLE_LABOR_TAX_CODE; |   if (TAXABLE_CATEGORIES.has(category ?? "")) return NONTAXABLE_TAX_CODE;
 * @mutate supabase/functions/_shared/salesTax.ts |     && (billingState ?? "").trim().toUpperCase() === "LA"; |     && billingState === "Louisiana";
 * @mutate supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts | if (taxedZeroOnTaxableLouisianaLabor(sessionTaxCents, | if (false && taxedZeroOnTaxableLouisianaLabor(sessionTaxCents,
 */
// @mutate src/pages/post-job/jobSubmitHelpers.ts | sales_tax_rate: salesTaxRateFraction(lockedSalesTaxRate), | sales_tax_rate: lockedSalesTaxRate,
// @mutate src/pages/post-job/jobSubmitHelpers.ts | Math.min(1, Math.max(0, percent / 100)) | percent / 100
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import {
  effectiveSalesTaxRate,
  laborTaxCode,
  CLEANING_TPP_TAX_CODE,
  CLOTHES_CLEANING_TAX_CODE,
  GARMENT_ALTERATIONS_TAX_CODE,
  salesTaxCeilingCents,
  NONTAXABLE_TAX_CODE,
  TAXABLE_CATEGORIES,
  TAXABLE_LABOR_TAX_CODE,
  taxedZeroOnTaxableLouisianaLabor,
} from "../../supabase/functions/_shared/salesTax";
import { categoryLabels } from "@/components/job-card/activityConstants";
import { blankComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";

const ROOT = resolve(__dirname, "../..");
const TAX_MODULE = "supabase/functions/_shared/salesTax.ts";

const sources = walkSource([resolve(ROOT, "supabase/functions")], [".ts"])
  .filter((f) => !/\.test\.ts$/.test(f))
  .map((f) => ({ file: relative(ROOT, f), src: blankComments(readFileSync(f, "utf8")) }));

/** Each balanced `{…}` (or `(…)`) that follows `needle`, needle included. */
function blocksAfter(src: string, needle: string, open: "{" | "("): string[] {
  const close = open === "{" ? "}" : ")";
  const out: string[] = [];
  let i = src.indexOf(needle);
  while (i >= 0) {
    let j = src.indexOf(open, i + needle.length - 1);
    const start = i;
    let depth = 0;
    for (; j < src.length; j++) {
      if (src[j] === open) depth++;
      else if (src[j] === close && --depth === 0) break;
    }
    out.push(src.slice(start, j + 1));
    i = src.indexOf(needle, j);
  }
  return out;
}

describe("Stripe tax codes (ME-043)", () => {
  it("every product_data and every Stripe Tax calculation carries a tax_code", () => {
    const missing: string[] = [];
    let productData = 0;
    let calcs = 0;
    for (const { file, src } of sources) {
      for (const b of blocksAfter(src, "product_data: {", "{")) {
        productData++;
        if (!/\btax_code:/.test(b)) missing.push(`${file}: ${b.slice(0, 90).replace(/\s+/g, " ")}`);
      }
      for (const c of blocksAfter(src, "tax.calculations.create(", "(")) {
        calcs++;
        if (!/\btax_code:/.test(c)) missing.push(`${file}: tax.calculations.create without tax_code`);
      }
    }
    expect(missing).toEqual([]);
    // Inventory floors: the scan must actually find the lines it checks.
    expect(productData).toBeGreaterThan(10);
    expect(calcs).toBeGreaterThan(1);
  });

  it("no txcd_ literal outside _shared/salesTax.ts", () => {
    const offenders = sources
      .filter(({ file, src }) => file !== TAX_MODULE && /["'`]txcd_\d+/.test(src))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
    const own = sources.find((s) => s.file === TAX_MODULE);
    expect(own && /"txcd_\d+"/.test(own.src)).toBe(true);
  });

  it("every automatic_tax function saves the collected address and pins tax_behavior on every price", () => {
    const problems: string[] = [];
    let files = 0;
    for (const { file, src } of sources) {
      if (!/automatic_tax:\s*\{\s*enabled:\s*true/.test(src)) continue;
      files++;
      if (!/customer_update\s*(?::|=)\s*\{\s*address:\s*["']auto["']/.test(src)) {
        problems.push(`${file}: automatic_tax without customer_update.address = "auto"`);
      }
      for (const b of blocksAfter(src, "price_data: {", "{")) {
        if (!/\btax_behavior:/.test(b)) problems.push(`${file}: price_data without tax_behavior`);
      }
    }
    expect(problems).toEqual([]);
    expect(files).toBeGreaterThan(4);
  });

  // Class guard: every edge write of jobs.sales_tax_rate goes through
  // effectiveSalesTaxRate (a fraction) or is a literal 0, because the CHECK
  // ck_jobs_sales_tax_rate_range admits only 0..1 (two writers stored a percent).
  it("every edge-function write of sales_tax_rate is effectiveSalesTaxRate(...) or 0, and that helper stays inside the CHECK", () => {
    const sites: string[] = [];
    const bad: string[] = [];
    for (const { file: f, src } of sources) {
      for (const m of src.matchAll(/(?:\bsales_tax_rate\s*:|\.sales_tax_rate\s*=)\s*([^,;\n]+)/g)) {
        const rhs = m[1].trim();
        sites.push(`${f}: ${rhs}`);
        if (!/^effectiveSalesTaxRate\(/.test(rhs) && rhs !== "0") bad.push(`${f}: ${rhs}`);
      }
    }
    expect(sites.length).toBeGreaterThan(2);
    expect(bad).toEqual([]);
    const check = readFileSync(resolve(ROOT, "supabase/migrations/20260902053840_money_columns_reject_negative_amounts.sql"), "utf8");
    expect(check).toMatch(/sales_tax_rate >= 0 AND sales_tax_rate <= 1/);
    for (const [tax, base] of [[1120, 11200], [1, 1], [99999, 100000], [0, 100], [100, 0]]) {
      const r = effectiveSalesTaxRate(tax, base);
      expect(r, `${tax}/${base}`).toBeGreaterThanOrEqual(0);
      expect(r, `${tax}/${base}`).toBeLessThanOrEqual(1);
    }
    expect(effectiveSalesTaxRate(1120, 11200)).toBe(0.1);
    expect(effectiveSalesTaxRate(5000, 1)).toBe(1); // clamped, never past the CHECK
  });

  // Q1486 (lh-money-escrow@5970a765f#4): the CLIENT insert builder wrote the
  // parish PERCENT (10.45) into the same 0..1 column. Harmless only while the
  // form passes 0; the class now covers every client write too.
  it("every client write of sales_tax_rate is salesTaxRateFraction(...) or 0, and that helper stays inside the CHECK", async () => {
    const client = walkSource([resolve(ROOT, "src")], [".ts", ".tsx"])
      .filter((f) => !/\.test\.tsx?$/.test(f) && !f.includes("integrations/supabase"))
      .map((f) => ({ file: relative(ROOT, f), src: blankComments(readFileSync(f, "utf8")) }));
    const sites: string[] = [];
    const bad: string[] = [];
    for (const { file: f, src } of client) {
      for (const m of src.matchAll(/(?:\bsales_tax_rate\s*:|\.sales_tax_rate\s*=)\s*([^,;\n]+)/g)) {
        const rhs = m[1].trim();
        sites.push(`${f}: ${rhs}`);
        if (!/^salesTaxRateFraction\(/.test(rhs) && rhs !== "0") bad.push(`${f}: ${rhs}`);
      }
    }
    expect(sites.length, "the scan found no client write: the regex or the walk is broken").toBeGreaterThan(0);
    expect(bad).toEqual([]);
    const { salesTaxRateFraction } = await import("@/pages/post-job/jobSubmitHelpers");
    for (const pct of [0, 10.45, 100, 250, -3]) {
      const r = salesTaxRateFraction(pct);
      expect(r, `${pct}%`).toBeGreaterThanOrEqual(0);
      expect(r, `${pct}%`).toBeLessThanOrEqual(1);
    }
    expect(salesTaxRateFraction(10.45)).toBe(0.1045);
  });

  it("every job category maps to a tax code: taxable ones to the labor code, the rest to Nontaxable", () => {
    const categories = Object.keys(categoryLabels);
    expect(categories.length).toBeGreaterThan(5);
    expect(TAXABLE_LABOR_TAX_CODE).not.toBe(NONTAXABLE_TAX_CODE);
    expect(NONTAXABLE_TAX_CODE).toBe("txcd_00000000");
    // A taxable category the app cannot post is a typo in the list.
    expect([...TAXABLE_CATEGORIES].filter((c) => !categories.includes(c))).toEqual([]);
    for (const c of categories) {
      expect(laborTaxCode(c), c).toBe(TAXABLE_CATEGORIES.has(c) ? TAXABLE_LABOR_TAX_CODE : NONTAXABLE_TAX_CODE);
    }
    for (const c of [null, undefined, "", "not_a_category"]) {
      expect(laborTaxCode(c)).toBe(NONTAXABLE_TAX_CODE);
    }
  });

  // Live Stripe Tax, 2026-10-12, taxcalc_1UPcYUKp2H4b7tECOt3PgfHe ($100 lines,
  // an address in Delcambre LA 70528): these came back standard_rated at 11.25%.
  // General - Services (txcd_20030000), Installation of TPP (txcd_20020018)
  // and Repairs to Real Property (txcd_20080007) came back $0 product_exempt.
  const LA_TAXED_LABOR_CODES = new Set(["txcd_20080005", "txcd_20090006"]);
  // txcd_20010003: Stripe TEST runs 41771910502 / 41778361627 (2026-11-03), $0 at 70112 and 70501 (fabric_cleaning HIGH).
  const LA_UNTAXED_CODES_MEASURED = ["txcd_20030000", "txcd_20020018", "txcd_20080007", "txcd_20010003"];

  it("the taxable labor code is one live Stripe Tax measured as TAXED in Louisiana (Q1578)", () => {
    expect(LA_TAXED_LABOR_CODES.size).toBeGreaterThan(0);
    expect(LA_UNTAXED_CODES_MEASURED).not.toContain(TAXABLE_LABOR_TAX_CODE);
    expect(LA_TAXED_LABOR_CODES.has(TAXABLE_LABOR_TAX_CODE), TAXABLE_LABOR_TAX_CODE).toBe(true);
    for (const c of TAXABLE_CATEGORIES) expect(LA_TAXED_LABOR_CODES.has(laborTaxCode(c)), c).toBe(true);
  });

  // Q2083 (owner option A 2026-10-23, kept by Option 1 2026-10-25): cleaning carpet, rugs, upholstery or
  // furniture takes Stripe's "Dry Cleaning - other than clothing" (txcd_20090024), taxed in Louisiana under
  // La. R.S. 47:301.3(5). Measured TAXED on Stripe TEST run 41778361627 (2026-11-03): $10.00 at 70112 and
  // $9.00 at 70501. Its first code, txcd_20010003, measured $0 there (LA_UNTAXED_CODES_MEASURED).
  // Altering clothes takes "Garment Alterations - separate from purchase of garment" (published code,
  // docs.stripe.com/tax/tax-codes). A job that fixes an item takes the measured repair code.
  it("the cleaning and alterations codes are Stripe's published ones, none measured exempt", () => {
    expect(CLEANING_TPP_TAX_CODE).toBe("txcd_20090024");
    expect(GARMENT_ALTERATIONS_TAX_CODE).toBe("txcd_20090002");
    expect(LA_UNTAXED_CODES_MEASURED).not.toContain(GARMENT_ALTERATIONS_TAX_CODE);
    expect(laborTaxCode("other", "clothing_alterations")).toBe(GARMENT_ALTERATIONS_TAX_CODE);
    expect(LA_UNTAXED_CODES_MEASURED).not.toContain(CLEANING_TPP_TAX_CODE);
    expect(laborTaxCode("cleaning", "fabric_cleaning")).toBe(CLEANING_TPP_TAX_CODE);
    expect(laborTaxCode("other", "item_repair")).toBe(TAXABLE_LABOR_TAX_CODE);
    // Q2083 part 2: Stripe publishes no laundry code for a non-business
    // customer (txcd_20090012 / txcd_20090026 are "business customer" only, read
    // 2026-11-02), so cleaning a poster's clothes takes "Dry Cleaning", the one
    // non-commercial clothing-cleaning code. Louisiana taxes laundry, cleaning
    // and pressing alike (La. R.S. 47:301.3 item 5).
    expect(CLOTHES_CLEANING_TAX_CODE).toBe("txcd_20090004");
    expect(["txcd_20090012", "txcd_20090026"]).not.toContain(CLOTHES_CLEANING_TAX_CODE);
    expect(LA_UNTAXED_CODES_MEASURED).not.toContain(CLOTHES_CLEANING_TAX_CODE);
    expect(laborTaxCode("cleaning", "clothes_cleaning")).toBe(CLOTHES_CLEANING_TAX_CODE);
    expect(LA_TAXED_LABOR_CODES.has(laborTaxCode("other", "item_repair"))).toBe(true);
    expect(salesTaxCeilingCents(10_000, "cleaning", "fabric_cleaning")).toBe(1_500);
    expect(taxedZeroOnTaxableLouisianaLabor(0, 10_000, "cleaning", "LA", "fabric_cleaning")).toBe(true);
  });

  it("the pre-Checkout tax ceiling covers the measured Louisiana rate and is 0 on exempt labor (Q1658)", () => {
    // 11.25%: Delcambre, live Stripe Tax 2026-10-12 (taxcalc_1UPcYUKp2H4b7tECOt3PgfHe).
    expect(salesTaxCeilingCents(10_000, "auto_repair")).toBeGreaterThanOrEqual(1_125);
    expect(salesTaxCeilingCents(26_000, "appliance_repair")).toBe(3_900);
    expect(salesTaxCeilingCents(26_000, "yard_work")).toBe(0);
    expect(salesTaxCeilingCents(0, "auto_repair")).toBe(0);
  });

  it("flags $0 tax on taxable labor billed to Louisiana, and nothing else", () => {
    expect(taxedZeroOnTaxableLouisianaLabor(0, 10_000, "auto_repair", "LA")).toBe(true);
    expect(taxedZeroOnTaxableLouisianaLabor(0, 10_000, "appliance_repair", " la ")).toBe(true);
    expect(taxedZeroOnTaxableLouisianaLabor(1_000, 10_000, "auto_repair", "LA")).toBe(false);
    expect(taxedZeroOnTaxableLouisianaLabor(0, 10_000, "yard_work", "LA")).toBe(false);
    expect(taxedZeroOnTaxableLouisianaLabor(0, 10_000, "auto_repair", "TX")).toBe(false);
    expect(taxedZeroOnTaxableLouisianaLabor(0, 10_000, "auto_repair", null)).toBe(false);
    expect(taxedZeroOnTaxableLouisianaLabor(0, 0, "auto_repair", "LA")).toBe(false);
    const webhook = sources.find((s) => s.file === "supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts");
    expect(webhook?.src).toMatch(/if \(taxedZeroOnTaxableLouisianaLabor\(sessionTaxCents,/);
    // Q2083 (b): the job-site figure when the session carries one, else Stripe's.
    expect(webhook?.src).toMatch(/const sessionTaxCents = sessionJobTaxCents\(session as any\) \?\? undefined;/);
  });
});
