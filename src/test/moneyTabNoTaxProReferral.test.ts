/**
 * JA-52 (audit 11-01): the Money tab's 1099-K note ended "talk to a tax professional about your situation". Owner rule
 * (no accountant or lawyer): never send people to a CPA or tax pro; state the published rule and cite it. The note keeps
 * the IRS link and says the IRS rule plainly (income is reportable whether or not a 1099-K is issued).
 *
 * Audit 11-30 High #8: the note's words live in the Money dictionary (enMoneyPages.ts, Spanish twin esMoneyPages.ts),
 * so this file reads both: the Spanish is held to the same rule.
 * Q3-24 (V-311): the note is MoneyTaxNote.tsx now, two lines (mny.taxLead2 + mny.taxBody2, mny.taxBody3 + the link).
 * @mutate src/lib/i18n/enMoneyPages.ts | Either way, money you earn here counts as income on your taxes.", | Talk to a tax professional about your situation.",
 * @mutate src/lib/i18n/esMoneyPages.ts | cuenta como ingreso en sus impuestos.", | cuenta como ingreso. Consulte a un profesional de impuestos.",
 *
 * Polish audit 11-27 #72 (rest): the note is two short sentences and "Learn more" (no em dash, no "check the IRS's own
 * guidance" sentence with its forced break); Receipts / More insights / Advanced analytics end in a 20px chevron, and no
 * rule splits Receipts from More insights.
 * @mutate src/lib/i18n/enMoneyPages.ts | Stripe, the company that handles our payments, sends you a 1099-K tax form if you earn over the IRS limit in a year. | If your payments pass the federal Form 1099-K reporting thresholds for the year, Stripe issues the form automatically — no action needed on your side.
 * @mutate src/components/profile/EarningsTab.tsx | <MoneyRecordRows showPayouts={!!stripeData?.connected \|\| stripeBones} earned /> | <MoneyRecordRows showPayouts={!!stripeData?.connected \|\| stripeBones} earned /><SectionRule />
 * Review of 158f991e74 (code-review): the Terms' Declutter tax paragraph also said "ask a tax professional about your
 * situation"; it now says we give no tax advice and links the IRS guidance, and this file reads the Terms too.
 * @mutate src/pages/info/legal/TermsSection.tsx | We don’t give tax advice; the IRS publishes the rules ( | We don’t give tax advice: ask a tax professional about your situation (
 * @mutate src/components/profile/earningsTab/MoneyRecordRows.tsx | <ChevronRight className="h-5 w-5 shrink-0" | <ChevronRight className="h-3 w-3 shrink-0"
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const NO_TAX_PRO = /tax professional|tax pro\b|accountant|\bCPA\b|profesional de impuestos|contador|asesor fiscal/i;

describe("the Money tab's tax note (JA-52)", () => {
  it("cites the IRS and never refers people to a tax professional or CPA", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/profile/EarningsTab.tsx"), "utf8"));
    const note = blankComments(readFileSync(resolve(__dirname, "../components/profile/earningsTab/MoneyTaxNote.tsx"), "utf8"));
    expect(src).toContain("<MoneyTaxNote />");
    expect(note).toContain("https://www.irs.gov/businesses/understanding-your-form-1099-k");
    expect(note).toContain('{t("mny.taxBody2")}');
    expect(note).toContain('{t("mny.taxBody3")}');
    expect(enMoneyPages["mny.taxBody3"]).toContain("Either way, money you earn here counts as income on your taxes.");
    // The same IRS rule in Spanish: it counts as income either way.
    expect(esMoneyPages["mny.taxBody3"]).toContain("cuenta como ingreso en sus impuestos.");
    expect(src).not.toMatch(NO_TAX_PRO);
    expect(note).not.toMatch(NO_TAX_PRO);
    for (const words of [enMoneyPages["mny.taxBody2"], esMoneyPages["mny.taxBody2"], enMoneyPages["mny.taxBody3"], esMoneyPages["mny.taxBody3"]]) expect(words).not.toMatch(NO_TAX_PRO);
  });

  it("#72: the note is short (no em dash, a Learn more link) and the money rows end in 20px chevrons with no rule between", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/profile/EarningsTab.tsx"), "utf8"));
    const file = blankComments(readFileSync(resolve(__dirname, "../components/profile/earningsTab/MoneyTaxNote.tsx"), "utf8"));
    const note = file.slice(file.indexOf('{t("mny.taxLead2")}'), file.lastIndexOf("</div>"));
    expect(note.length).toBeGreaterThan(100);
    expect(note).toContain('</strong> {t("mny.taxBody2")}');
    expect(note).toMatch(/>\s*\{t\("mny\.learnMoreIrs"\)\}\s*</);
    expect(enMoneyPages["mny.learnMoreIrs"]).toBe("Learn more on IRS.gov");
    // V-311: body size and a readable width, not an 11px line 1,050px long. The width is a text measure
    // (max-w-prose), never a page measure: a Profile tab sets none of its own (onePageColumn.test.ts).
    expect(file).toMatch(/className="text-ds-14 [^"]*max-w-prose\b/);
    // Short sentences, no em dash, no dangling "(IRS)".
    for (const sentences of [enMoneyPages["mny.taxBody2"], esMoneyPages["mny.taxBody2"], enMoneyPages["mny.taxBody3"], esMoneyPages["mny.taxBody3"]]) {
      expect(sentences).not.toContain("—");
      expect(sentences).not.toContain("(IRS)");
      expect(sentences.length).toBeGreaterThan(40);
      expect(sentences.length).toBeLessThan(220);
    }
    // Nothing follows the link (the old note had a sentence after it).
    expect(note).toMatch(/\{t\("mny\.learnMoreIrs"\)\}\s*<\/a>\s*<\/p>\s*<\/div>\s*$/);
    const rows = src.slice(src.indexOf("<MoneyRecordRows"), src.indexOf("<Collapsible>"));
    expect(rows).not.toContain("<SectionRule");
    // Audit 11-30 #92: More insights opens in place, so its chevron points down; Advanced analytics opens a page.
    // @mutate src/components/profile/EarningsTab.tsx |                 <ChevronDown\n |                 <ChevronRight\n
    expect(src.match(/<ChevronRight\s+className="h-5 w-5 shrink-0/g)?.length).toBe(1);
    expect(src).toMatch(/<ChevronDown\s+className="h-5 w-5 shrink-0 transition-transform group-data-\[state=open\]:rotate-180"/);
    // Polish 12-02 #174/#201: the 44px target is the layout-free `tap-44` hit area, not a 44px-tall inline-flex box
    // that stretched the note's line.
    // @mutate src/components/profile/earningsTab/MoneyTaxNote.tsx | className="link-standard underline underline-offset-2 tap-44 font-semibold" | className="link-standard underline underline-offset-2 inline-flex min-h-11 items-center align-middle font-semibold"
    const linkClass = note.match(/<a\b[\s\S]*?className="([^"]*)"/)?.[1] ?? "";
    expect(linkClass.split(/\s+/)).toContain("tap-44");
    expect(linkClass.split(/\s+/)).toContain("link-standard");
    expect(linkClass.split(/\s+/)).toContain("underline"); // V-311: it looks like a link
    expect(linkClass).not.toMatch(/\bmin-h-11\b|\binline-flex\b/);
    expect(src).not.toContain("&rsaquo;");
    const recordRows = blankComments(readFileSync(resolve(__dirname, "../components/profile/earningsTab/MoneyRecordRows.tsx"), "utf8"));
    expect(recordRows).toContain('<ChevronRight className="h-5 w-5 shrink-0"');
    expect(recordRows).not.toContain("&rsaquo;");
  });

  it("the Terms never refer people to a tax professional or CPA either", () => {
    const terms = blankComments(readFileSync(resolve(__dirname, "../pages/info/legal/TermsSection.tsx"), "utf8"));
    expect(terms).toContain("We don’t give tax advice");
    expect(terms).not.toMatch(/tax professional|tax pro\b|accountant|\bCPA\b/i);
  });
});
