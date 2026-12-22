import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";

/**
 * Owner 2026-10-25 (pop-up): the Helpr's earnings tax export drops the
 * "Platform Fee" column; it shows the job's gross, parish tax and net payout
 * only, in the CSV, the PDF and the dialog's description.
 *
 * Q4-71 review (JOB-345): the column names now come from enMoneyPages (mny.x.csv* / pdfCol*), so the file reads in the
 * member's language; the English is word for word what it was, and the dictionaries are scanned for a fee column too.
 *
 * @mutate src/components/EarningsExport.tsx | t("mny.x.csvGross"), t("mny.x.csvTax"), t("mny.x.csvNet"), | t("mny.x.csvGross"), "Platform Fee (USD)", t("mny.x.csvTax"), t("mny.x.csvNet"),
 * @mutate src/lib/i18n/enMoneyPages.ts |   "mny.x.pdfColGross": "Gross", |   "mny.x.pdfColGross": "Gross", "mny.x.pdfColFee": "Platform Fee",
 */
const src = readFileSync(resolve(__dirname, "EarningsExport.tsx"), "utf8");
const enSrc = readFileSync(resolve(__dirname, "../lib/i18n/enMoneyPages.ts"), "utf8");
/** The export's own words in the dictionary: the mny.x.csv* and mny.x.pdf* keys. */
const exportWords = enSrc.split("\n").filter((l) => /"mny\.x\.(csv|pdf)\w*":/.test(l)).join("\n");

describe("the earnings export shows no fee", () => {
  it("no fee column, figure or word in the CSV, the PDF or the description", () => {
    expect(src).not.toMatch(/Platform Fee|platform fee|"Fee"|r\.platform_fee|totals\.fee|totFee/);
    expect(exportWords.split("\n").length).toBeGreaterThan(20);
    expect(exportWords).not.toMatch(/Fee|fee/);
  });
  it("still has gross, parish tax and net payout", () => {
    expect(src).toContain('t("mny.x.csvGross"), t("mny.x.csvTax"), t("mny.x.csvNet"),');
    expect(src).toContain('t("mny.x.pdfColGross"), t("mny.x.pdfColParishTax"), t("mny.x.pdfColNet"), t("mny.x.pdfColTip")]]');
    expect([enMoneyPages["mny.x.csvGross"], enMoneyPages["mny.x.csvTax"], enMoneyPages["mny.x.csvNet"]])
      .toEqual(["Gross Earnings (USD)", "Parish Tax Collected (USD)", "Net Payout (USD)"]);
    expect([enMoneyPages["mny.x.pdfColGross"], enMoneyPages["mny.x.pdfColParishTax"], enMoneyPages["mny.x.pdfColNet"]])
      .toEqual(["Gross", "Parish Tax", "Net Payout"]);
  });
});
