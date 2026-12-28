// @mutate src/lib/i18n/enQuotePages.ts | "qt.payNow": "Pay now", | "qt.payNow": "Pay it now",
// @mutate src/lib/cardHoldRead.ts | wordInLang(fee > 0 ? "pd.savedFee" : "pd.saved", CARD_HOLD_COPY.scheduled(line.amountCents, fee), vars) | CARD_HOLD_COPY.scheduled(line.amountCents, fee)
/**
 * JPO-24 (audit 12-27): the quote screens and the paid screen draw their English inline with wordInLang(key, English);
 * enQuotePages.ts holds the same English so the Spanish is typed against it. Every key used has an entry, the English is
 * the same in both places, no entry is unused, and the Spanish carries the same {blanks}. Then the paid screen's money
 * lines, in both languages.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { enQuotePages } from "@/lib/i18n/enQuotePages";
import { esQuotePages } from "@/lib/i18n/esQuotePages";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { cardHoldSentence } from "@/lib/cardHoldRead";
import { paymentHeading } from "@/pages/post-job/paymentReturnCopy";
import { noHireLine } from "@/pages/post-job/PaymentWhatsNext";
import { NO_HIRE_REFUND } from "@/lib/refundWords";
import { CARD_HOLD_COPY } from "../../../supabase/functions/_shared/cardHoldCopy";

const FILES = [
  ...["src/components/quotes", "src/pages/quotes"].flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(String(f)) && !/\.test\./.test(String(f))).map((f) => `${d}/${f}`)),
  ...["PaymentSuccess.tsx", "PaymentReturnBody.tsx", "PaidAmountLine.tsx", "PaymentWhatsNext.tsx", "ContactSupportButton.tsx", "paymentReturnCopy.ts", "FormStep.tsx"].map((f) => `src/pages/post-job/${f}`),
  "src/components/postjob/PaymentLifecycleSteps.tsx", "src/lib/cardHoldRead.ts",
];
const source = FILES.map((f) => readFileSync(f, "utf8")).join("\n");
const en = enQuotePages as Record<string, string>;
const es = esQuotePages as Record<string, string>;
const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

afterEach(() => __resetLangForTests());

describe("JPO-24: the quote and paid screens have their Spanish", () => {
  it("each inline English is the dictionary's, word for word", () => {
    const used = [...source.matchAll(/wordInLang\("((?:qt|pd)\.[\w.]+)", "((?:[^"\\]|\\.)*)"/g)];
    expect(used.length).toBeGreaterThan(120);
    for (const [, key, english] of used) expect(en[key], key).toBe(JSON.parse(`"${english}"`));
  });

  it("every entry is used, and none is missing", () => {
    const named = new Set([...source.matchAll(/"((?:qt|pd)\.[\w.]+)"/g)].map((m) => m[1]));
    expect([...named].filter((k) => !(k in en))).toEqual([]);
    expect(Object.keys(en).filter((k) => !named.has(k))).toEqual([]);
  });

  it("the Spanish carries the same blanks and is not the English", () => {
    const same = Object.keys(en).filter((k) => es[k] === en[k]);
    expect(same).toEqual([]);
    for (const k of Object.keys(en)) expect(blanks(es[k]), k).toEqual(blanks(en[k]));
  });

  it("the held-card lines are the server's in English and say the same in Spanish", async () => {
    expect(cardHoldSentence({ scheduled: true, amountCents: 2500 })).toBe(CARD_HOLD_COPY.scheduled(2500));
    expect(cardHoldSentence({ scheduled: false, amountCents: 5200, feeCents: 200 })).toBe(CARD_HOLD_COPY.held(5200, 200));
    expect(en["pd.saved"].replace("{amount}", "$25")).toBe(CARD_HOLD_COPY.scheduled(2500));
    expect(en["pd.heldFee"].replaceAll("{fee}", "$2").replace("{amount}", "$52")).toBe(CARD_HOLD_COPY.held(5200, 200));
    expect(en["pd.savedFee"].replaceAll("{fee}", "$2").replace("{amount}", "$52")).toBe(CARD_HOLD_COPY.scheduled(5200, 200));
    expect(en["pd.held"].replace("{amount}", "$52")).toBe(CARD_HOLD_COPY.held(5200));
    expect(en["pd.releasedBody"].replace("{title}", "Mow")).toBe(CARD_HOLD_COPY.released("Mow"));
    expect(en["pd.noHire"]).toBe(NO_HIRE_REFUND);
    setLang("es");
    await ensureLangLoaded();
    expect(cardHoldSentence({ scheduled: true, amountCents: 2500 })).toBe("Su tarjeta está guardada. Retendremos $25 unos 4 días antes del trabajo, y solo se le cobra cuando contrata a alguien.");
    expect(cardHoldSentence({ scheduled: false, amountCents: 5200, feeCents: 200 })).toContain("retención de $52, que incluye $2 de la tarifa única de configuración de la cuenta");
    expect(paymentHeading("held", true)).toBe("Su trabajo está publicado");
    expect(noHireLine(null)).toContain("se le devuelve su dinero");
  });
});
