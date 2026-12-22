/**
 * Audit 12-1 High #4 (rest) and Low #127: Post a job's pay wording read English in Spanish: the Price step's
 * "Pay by card..." intro, Review's intro, "Held safely until you approve the work.", "Save card for next time" and
 * its Stripe line, the "Next: pay by card..." line, and the Details step's Sales tax row ("Sales tax: none of these
 * jobs"). Translation only: what is charged, and when, is unchanged; English is word for word what it was, except the
 * tax row, which #127 rewords to "Sales tax: none" and a plain sentence.
 *
 * @mutate src/components/postjob/CheckoutPlainYouPay.tsx | {tr("postJob.m.heldApprove")} | Held safely until you approve the work.
 * @mutate src/components/postjob/detailsSection/TaxKindQuestion.tsx | {t("postJob.tax.rowNote")} | Taxed only if it fixes an item, cleans carpet, furniture or clothes, or alters clothes.
 * @mutate src/lib/postPromiseInLang.ts | return wordInLang("postJob.m.postPromise", CARD_HOLD_COPY.postPromise); | return CARD_HOLD_COPY.postPromise;
 * @mutate src/lib/walletsLive.ts | return wordInLang("postJob.m.payNext", payNextLine(wallets, true), { ways: ways.join(", ") }); | return payNextLine(wallets, true);
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());

const { CheckoutPlainYouPay } = await import("@/components/postjob/CheckoutPlainYouPay");
const { TaxKindQuestion } = await import("@/components/postjob/detailsSection/TaxKindQuestion");
const { postPromiseInLang } = await import("@/lib/postPromiseInLang");
const { payNextInLang, payNextLine } = await import("@/lib/walletsLive");
const { CARD_HOLD_COPY } = await import("../../supabase/functions/_shared/cardHoldCopy");
const { setLang, ensureLangLoaded, __resetLangForTests, t } = await import("@/lib/i18n/language");

afterEach(() => { cleanup(); __resetLangForTests(); });
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

function screens(): string {
  render(<CheckoutPlainYouPay total={120} />);
  const pay = document.body.textContent ?? "";
  cleanup();
  render(<TaxKindQuestion category="cleaning" taxKind={null} setTaxKind={() => {}} />);
  const tax = document.querySelector("[data-tax-kind-question]")?.textContent ?? "";
  cleanup();
  return `${pay} | ${tax}`;
}

describe("audit 12-1 #4/#127: Post a job's pay words", () => {
  it("English: the same words (the tax row reworded by #127)", () => {
    expect(screens()).toBe("You pay$120Held safely until you approve the work. | Sales tax: noneMost jobs have no sales tax. Change it if this job fixes an item, cleans carpet, furniture or clothes, or alters clothes.Change");
    expect(postPromiseInLang()).toBe(CARD_HOLD_COPY.postPromise);
    expect(postPromiseInLang(true)).toBe(CARD_HOLD_COPY.postPromiseBank);
    expect(payNextInLang()).toBe(payNextLine());
    expect(t("postJob.m.saveCard")).toBe("Save card for next time");
  });

  it("Spanish: no English left in any of them", async () => {
    await spanish();
    const s = screens();
    expect(s).toContain("Retenido de forma segura hasta que usted apruebe el trabajo.");
    expect(s).toContain("Impuesto de venta: ninguno");
    expect(s).toContain("Cambiar");
    expect(s).not.toMatch(/Held safely|Sales tax|Most jobs|Change/);
    expect(postPromiseInLang()).toMatch(/^Solo se le cobra cuando contrata a un Helpr\./);
    expect(postPromiseInLang(true)).toMatch(/^Si paga con tarjeta, solo se le cobra cuando contrata a un Helpr\./);
    expect(payNextInLang()).toBe("Siguiente: pague con tarjeta, Apple Pay o Google Pay en una página segura.");
    expect(payNextInLang(true)).toBe("Siguiente: pague con tarjeta, Apple Pay, Google Pay o cuenta bancaria en una página segura.");
    // Walk2 review: plain, grammatical Spanish for who is charged and how ("se cobra a esa tarjeta", "con cuenta bancaria").
    expect(t("postJob.m.saveCardRepeat")).toContain("cada visita posterior se cobra a esa tarjeta unos días antes");
    expect(t("postJob.m.postPromiseBank")).toContain("Si paga con cuenta bancaria, se le cobra al publicar, y a un reembolso se le resta el costo de procesamiento.");
    expect(t("postJob.tax.rowNote")).toMatch(/o hace arreglos de ropa\.$/);
    for (const k of ["postJob.m.saveCard", "postJob.m.saveCardStripe", "postJob.m.saveCardRepeat", "postJob.m.checkQuotes", "postJob.m.checkChargedAtPost", "postJob.m.chargedAtPost", "postJob.m.heldDone"] as const) {
      expect(t(k), k).not.toMatch(/\b(the|you|your|card|charged)\b/i);
    }
  });
});
