/**
 * Audit 11-30 High #8 (owner: "relaunch audits and fix everything found"): Money (Earned, Spent, the range row, the
 * Declutter sales list, the tax note, the wallet), Receipts, Payout history, Account and security, Notifications
 * (the push card, the rows, the SMS consent), You and Home's gift guides way in were mostly English for a member who
 * reads the app in Spanish. Each now reads its words from the dictionary; English members read the old words, word
 * for word. The SMS consent (TCPA) keeps every legal element in Spanish, and the English consent is unchanged.
 * Source scan: spanishScreensUseDictionary (CONVERTED gains the Money / security / notifications pieces).
 *
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx | {tipCount === 0 ? t("mny.noTips") : tipCount === 1 ? t("mny.inTipsOne") : t("mny.inTipsN", { n: tipCount })} | in tips · {tipCount} tips
 * @mutate src/components/profile/earningsTab/MoneyRecordRows.tsx |     { key: "receipts", title: t("mny.receipts"), sub: t("mny.receiptsSub") }, |     { key: "receipts", title: "Receipts", sub: "What you paid, amounts owed and tax forms" },
 * @mutate src/components/profile/earningsTab/moneyWords.ts |   [new RegExp(`^${MONEY} refunded$`), "mny.rc.amountRefunded"], |
 * @mutate src/components/profile/sessionSeenWords.ts |       if (part === "Active now") return t("sec.seen.active"); |
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx |                 {smsConsentBeforeLinks(getLang())}{" "} |                 {SMS_CONSENT_TEXT_BEFORE_LINKS}{" "}
 * @mutate src/lib/smsConsent.ts | Pueden aplicarse tarifas de mensajes y datos. | Pueden aplicarse tarifas.
 * @mutate src/lib/declutter/salePayouts.ts |   return tr("mny.saleNotSent"); |   return "Not sent yet";
 * @mutate src/lib/nativeShare.ts |   toast(wordInLang("dl.title", "Downloaded"), { |   toast(`${fileName} downloaded`, {
 * @mutate src/components/notificationPreferences/MessagePreviewRow.tsx |             {t("np.mp.body")}\n |             Off: alerts say only who wrote. Emails never include the words.\n
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { MoneyRecordRows } from "@/components/profile/earningsTab/MoneyRecordRows";
import { MoneyViewSwitcher } from "@/components/profile/earningsTab/MoneyViewSwitcher";
import { moneyNote, moneyWord } from "@/components/profile/earningsTab/moneyWords";
import { sessionSeenInLang, sessionSeenWords } from "@/components/profile/sessionSeenWords";
import { MessagePreviewRow } from "@/components/notificationPreferences/MessagePreviewRow";
import { salePayoutWords, type SalePayout } from "@/lib/declutter/salePayouts";
import { SMS_CONSENT_TEXT_BEFORE_LINKS, SMS_CONSENT_TEXT_BEFORE_LINKS_ES, smsConsentBeforeLinks } from "@/lib/smsConsent";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null }) }));

const ROOT = resolve(__dirname, "..", "..");
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
/** The same word in both languages, on purpose (a name, a unit). */
const SAME_ON_PURPOSE = new Set(["mny.rc.total", "sec.grace1", "sec.grace5", "np.dc.title"]);
const NEW_KEYS = (dict: Record<string, string>, prefix: RegExp) => Object.keys(dict).filter((k) => prefix.test(k));

describe("audit 11-30 High #8: home and account words have their Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  const pairs: [string, Record<string, string>, Record<string, string>, RegExp, number][] = [
    ["Money pages", enMoneyPages, esMoneyPages, /^mny\./, 150],
    ["Account and security", enAccount, esAccount, /^sec\./, 40],
    ["Notifications", enNotifPrefs, esNotifPrefs, /^np\.(push|mp|sh|qr|dc|noEmail)/, 20],
    ["You and Home", enYourPage, esYourPage, /^yp\.(payout|giftGuides)/, 7],
  ];
  for (const [name, en, esDict, prefix, floor] of pairs) {
    it(`${name}: every word has a Spanish twin in es.ts, with the same blanks`, () => {
      const keys = NEW_KEYS(en, prefix);
      expect(keys.length).toBeGreaterThan(floor);
      for (const k of keys) {
        expect((es as Record<string, string>)[k], k).toBe(esDict[k]);
        if (!SAME_ON_PURPOSE.has(k)) expect(esDict[k], `${k} still English`).not.toBe(en[k]);
        expect(placeholders(esDict[k]), k).toEqual(placeholders(en[k]));
      }
    });
  }

  it("#96: the download toast has a short title and keeps the file name in its line", () => {
    const share = src("src/lib/nativeShare.ts");
    expect(share).toContain('toast(wordInLang("dl.title", "Downloaded"), {');
    expect(share).toContain('wordInLang("dl.where", `${fileName} is in your browser\'s downloads.`, { file: fileName })');
    expect(enAccount["dl.where"]).toContain("{file}");
    expect(esAccount["dl.where"]).toContain("{file}");
  });

  it("the tax note keeps the IRS rule in Spanish and refers no one to a tax professional", () => {
    // Q3-24 (V-311): the note is two lines now (mny.taxBody2 + mny.taxBody3).
    expect(esMoneyPages["mny.taxBody2"]).toMatch(/1099-K/);
    expect(esMoneyPages["mny.taxBody2"]).toMatch(/IRS/);
    expect(esMoneyPages["mny.taxBody3"]).toMatch(/De cualquier forma, el dinero que gana aquí cuenta como ingreso/);
    for (const k of ["mny.taxBody2", "mny.taxBody3"] as const) expect(esMoneyPages[k]).not.toMatch(/profesional|contador|asesor/i);
  });

  it("the SMS consent: English unchanged, Spanish carries every legal element, STOP and HELP stay the carrier words", () => {
    expect(SMS_CONSENT_TEXT_BEFORE_LINKS).toBe(
      "Text me alerts from Louisiana Helpr about my jobs, offers and new messages at this number. Message frequency varies. Msg & data rates may apply. Reply STOP to cancel, HELP for help. Consent is not a condition of using Louisiana Helpr. See our",
    );
    const esText = SMS_CONSENT_TEXT_BEFORE_LINKS_ES;
    for (const element of [
      /Louisiana Helpr sobre mis trabajos, ofertas y mensajes nuevos/, // who sends, about what
      /a este número/, // to this number
      /La frecuencia de los mensajes varía/, // frequency varies
      /Pueden aplicarse tarifas de mensajes y datos/, // msg & data rates may apply
      /Responda STOP para cancelar/, // STOP
      /HELP para obtener ayuda/, // HELP
      /El consentimiento no es una condición para usar Louisiana Helpr/, // not a condition of use
      /Consulte nuestros$/, // the Terms and Privacy links follow
    ]) expect(esText).toMatch(element);
    expect(smsConsentBeforeLinks("en")).toBe(SMS_CONSENT_TEXT_BEFORE_LINKS);
    expect(smsConsentBeforeLinks("es")).toBe(esText);
    // The card shows the member's language in both places the consent appears (the live box and its size twin).
    const card = src("src/components/notificationPreferences/SmsAlertsCard.tsx");
    expect(card.match(/smsConsentBeforeLinks\(getLang\(\)\)/g)?.length).toBe(2);
    expect(card).not.toMatch(/\{SMS_CONSENT_TEXT_BEFORE_LINKS\}/);
  });

  it("English: the Earned card, the record rows and the switch read the old words", () => {
    const { container } = render(
      <MemoryRouter>
        <MoneyViewSwitcher value="earned" onChange={() => {}} />
        <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={50} jobCount={2} saleCount={1} tipsDollars={0} tipCount={0} inProgressCount={0} />
        <MoneyRecordRows showPayouts />
      </MemoryRouter>,
    );
    const text = container.textContent ?? "";
    for (const w of ["Earned", "Spent", "Lifetime", "total earned · 2 jobs · 1 sale", "No tips yet", "Payout history", "Receipts", "What you paid, amounts owed and tax forms"]) expect(text).toContain(w);
  });

  it("Spanish: the same screen has no English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { container } = render(
      <MemoryRouter>
        <MoneyViewSwitcher value="earned" onChange={() => {}} />
        <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={50} jobCount={2} saleCount={1} tipsDollars={0} tipCount={0} inProgressCount={0} />
        <MoneyRecordRows showPayouts />
        <MessagePreviewRow loaded savingKey={null} checked={false} onToggle={() => {}} disabled={false} dimmed={false} saving={false} />
      </MemoryRouter>,
    );
    const text = container.textContent ?? "";
    for (const w of ["Ganado", "Gastado", "Todo", "total ganado · 2 trabajos · 1 venta", "Todavía no hay propinas", "Historial de pagos", "Recibos", "Mostrar el texto del mensaje en las alertas"]) expect(text).toContain(w);
    expect(text).toContain("$50.00");
    for (const w of ["Earned", "Spent", "Lifetime", "total earned", "in tips", "Payout history", "Receipts", "Show message text", "Emails never"]) expect(text).not.toContain(w);
  });

  it("Spanish: the money notes and the sessions line keep their amounts and dates, words translated", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(moneyNote(" · Cancelled · $23.97 refunded", "es")).toBe(" · Cancelado · $23.97 reembolsado");
    expect(moneyNote(" · includes $3.00 tip", "es")).toBe(" · incluye $3.00 de propina");
    expect(moneyNote(" · Cancelled · $23.97 refunded", "en")).toBe(" · Cancelled · $23.97 refunded");
    expect(moneyWord("Service fee")).toBe("Tarifa de servicio");
    expect(moneyWord("Card processing cost isn't refunded.")).toBe("El costo de procesamiento de la tarjeta no se reembolsa.");
    const now = Date.parse("2026-11-30T12:00:00Z");
    const line = sessionSeenWords({ isThisDevice: false, lastSeenAt: now - 6 * 3_600_000, count: 33, now });
    expect(line).toBe("Last seen 6h ago · 33 sign-ins");
    expect(sessionSeenInLang(line, "es")).toBe("Visto hace 6 h · 33 inicios de sesión");
    expect(sessionSeenInLang("Active now · 17 sign-ins", "es")).toBe("Activo ahora · 17 inicios de sesión");
    const sale = { status: "pending", executed_at: null } as unknown as SalePayout;
    expect(salePayoutWords(sale)).toBe("Aún no enviado");
  });
});
