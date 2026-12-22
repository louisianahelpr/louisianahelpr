/**
 * Audit 12-1 Medium #46 / #66 (rest): in Spanish the Gift card tab was entirely English ("Gift card", "Send credit
 * toward any job on Helpr…", "Who's this for?", the occasions, "Never expires", "Use this gift"). Wording only: the
 * amounts, the occasion id sent to checkout and every gate in CreditCard are unchanged.
 *
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |           {wordInLang("gc.use", "Use this gift")} |           Use this gift
 * @mutate src/pages/profile/giftCards/OccasionChips.tsx |                     {wordInLang(`gc.occ.${o.id}`, o.label)} |                     {o.label}
 * @mutate src/pages/profile/giftCards/StatusPill.tsx |       {wordInLang(`gc.pill.${MAP[status] ? status : "unknown"}`, s.label)} |       {s.label}
 * @mutate src/pages/profile/GiftCard.tsx | <ProfileTabHeader title={wordInLang("gc.title", "Gift cards")} onBack={onBack} /> | <ProfileTabHeader title="Gift cards" onBack={onBack} />
 * @mutate src/pages/profile/giftCards/giftChargeSentence.ts |   return wordInLang("gc.chargedTotal", `You'll be charged ${amount} in total. That includes a one-time card handling charge. They get the whole gift.`, { amount }); |   return `You'll be charged ${amount} in total. That includes a one-time card handling charge. They get the whole gift.`;
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |       : wordInLang("gc.fromWho", `from ${donorFirst}`, { who: donorFirst }); |       : `from ${donorFirst}`;
 * @mutate src/pages/profile/giftCards/GiftCardPreview.tsx |                 {wordInLang("gc.goodToward", "Good toward a job or a Declutter buy on Louisiana Helpr.")} |                 Good toward a job or a Declutter buy on Louisiana Helpr.
 * @mutate src/pages/profile/giftCards/RecipientPicker.tsx | placeholder={wordInLang("gc.rp.placeholder", "Name or email address…")} | placeholder="Name or email address…"
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { CreditCard } from "@/pages/profile/giftCards/CreditCard";
import { OccasionChips } from "@/pages/profile/giftCards/OccasionChips";
import { StatusPill } from "@/pages/profile/giftCards/StatusPill";
import { WhatIsThis } from "@/pages/profile/giftCards/WhatIsThis";
import { GiftCardPreview } from "@/pages/profile/giftCards/GiftCardPreview";
import { giftChargeSentence } from "@/pages/profile/giftCards/giftChargeSentence";
import { GIFT_OCCASIONS } from "@/pages/profile/giftCards/giftCardDesigns";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));
const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const gift = {
  id: "g1", amount: 25, status: "sent", payment_status: "paid", recipient_id: "me", donor_id: "d1",
  donor: { full_name: "Ann Lee" }, expires_at: null, message: null, claim_token: null, recipient_email: null,
} as unknown as GiftCardRow;

describe("audit 12-1 #46 / #66: the Gift card tab in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every gift word has a Spanish twin with the same blanks, and every occasion has a word", () => {
    const keys = Object.keys(enAccount).filter((k) => k.startsWith("gc."));
    expect(keys.length).toBeGreaterThan(35);
    for (const k of keys) {
      const w = (esAccount as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe((enAccount as Record<string, string>)[k]);
      expect(ph(w), k).toEqual(ph((enAccount as Record<string, string>)[k]));
    }
    for (const o of GIFT_OCCASIONS) expect(keys, o.id).toContain(`gc.occ.${o.id}`);
  });

  it("English readers see the same English", () => {
    render(<><WhatIsThis /><CreditCard credit={gift} currentUserId="me" onRedeem={() => {}} /><OccasionChips occasionId="birthday" setOccasionId={() => {}} /></>);
    expect(screen.getByText(/Send credit toward any job on Helpr/)).toBeTruthy();
    expect(screen.getByText("Never expires")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use this gift" })).toBeTruthy();
    expect(screen.getByText("Ready to use")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Birthday" })).toBeTruthy();
  });

  it("Spanish: the intro, a received gift, its pill and the occasions", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<><WhatIsThis /><CreditCard credit={gift} currentUserId="me" onRedeem={() => {}} /><OccasionChips occasionId="birthday" setOccasionId={() => {}} /><StatusPill status="nonsense" /></>);
    expect(screen.getByText(/Envíe una tarjeta de regalo para un trabajo o una compra en Declutter en Louisiana Helpr/)).toBeTruthy();
    expect(screen.getByText("Nunca vence")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Usar este regalo" })).toBeTruthy();
    expect(screen.getByText("Listo para usar")).toBeTruthy();
    expect(screen.getByText("No disponible")).toBeTruthy();
    expect(screen.getByText("Ocasión")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cumpleaños" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/Never expires|Use this gift|Ready to use|Birthday|Occasion|Send credit/);
  });

  it("the tab's own lines go through the dictionary", () => {
    // Q3-20 moved the received list (heading, empty line, its two retries) into ReceivedGiftsSection; the tab is both files.
    const page = src("src/pages/profile/GiftCard.tsx") + src("src/pages/profile/giftCards/ReceivedGiftsSection.tsx");
    for (const k of ["gc.title", "gc.amount", "gc.custom", "gc.range", "gc.note", "gc.continue", "gc.received", "gc.sent", "gc.receivedEmpty", "gc.sentEmpty"]) {
      expect(page, k).toContain(`wordInLang("${k}"`);
    }
    expect(src("src/pages/profile/giftCards/RecipientPicker.tsx")).toContain('wordInLang("gc.whoFor"');
  });

  it("review 12-1: the charge line, the from/to line, the preview, picker, placeholders, errors and Try again read Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(giftChargeSentence(1061)).toBe("Se le cobrará $10.61 en total. Eso incluye un cargo único por el manejo de la tarjeta. La persona recibe el regalo completo.");
    expect(giftChargeSentence(null)).toBe("Verá su total antes de pagar.");
    const sent = { ...gift, recipient_id: null, recipient_email: "b@x.co" } as unknown as GiftCardRow;
    render(<>
      <CreditCard credit={gift} currentUserId="me" onRedeem={() => {}} />
      <CreditCard credit={sent} perspective="sent" />
      <GiftCardPreview design={GIFT_OCCASIONS[0].designs[0]} amount={null} />
    </>);
    expect(screen.getByText("de Ann L.")).toBeTruthy();
    expect(screen.getByText("para b@x.co")).toBeTruthy();
    expect(screen.getByText("Elija una cantidad")).toBeTruthy();
    expect(screen.getByText("Válido para un trabajo o una compra en Declutter en Louisiana Helpr.")).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/\bfrom \b|\bto b@|Good toward|Pick an amount|You'll be charged|Name or email/);
    for (const o of GIFT_OCCASIONS) expect(Object.keys(esAccount), o.id).toContain(`gc.note.${o.id}`);
  });

  it("review 12-1: no raw English line is left in the picker, the page's errors or its retry buttons", () => {
    const picker = src("src/pages/profile/giftCards/RecipientPicker.tsx");
    for (const k of ["gc.rp.placeholder", "gc.rp.aria", "gc.rp.clear", "gc.rp.badEmail", "gc.rp.self", "gc.rp.keepTyping", "gc.rp.searching", "gc.rp.none", "gc.rp.searchFailed"]) {
      expect(picker, k).toContain(`wordInLang("${k}"`);
    }
    expect(picker).not.toMatch(/placeholder="|aria-label="/);
    const page = src("src/pages/profile/GiftCard.tsx") + src("src/pages/profile/giftCards/ReceivedGiftsSection.tsx");
    expect(page).not.toMatch(/throw new Error\(["`]/);
    expect(page).toContain("wordInLang(`gc.note.${occasion.id}`, occasion.notePlaceholder)");
    expect(page).toContain('errorToast(wordInLang("gc.sendFailed"');
    // Every ErrorState / OfflineEmptyState on the tab names its button in the reader's language ("Toque Intentar de nuevo").
    const retries = page.match(/retryLabel=\{wordInLang\("core\.tryAgain"/g) ?? [];
    expect(retries.length).toBe(4);
    expect((esAccount as Record<string, string>)["gc.intro"]).toContain("a esa persona un enlace");
  });
});
