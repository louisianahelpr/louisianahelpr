/**
 * Audit 12-1 Medium #46 / #66 (rest): in Spanish the Gift card tab was entirely English ("Gift card", "Send credit
 * toward any job on Helpr…", "Who's this for?", the occasions, "Never expires", "Use this gift"). Wording only: the
 * amounts, the occasion id sent to checkout and every gate in CreditCard are unchanged.
 *
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |           {wordInLang("gc.use", "Use this gift")} |           Use this gift
 * @mutate src/pages/profile/giftCards/OccasionChips.tsx |                     {wordInLang(`gc.occ.${o.id}`, o.label)} |                     {o.label}
 * @mutate src/pages/profile/giftCards/StatusPill.tsx |       {wordInLang(`gc.pill.${MAP[status] ? status : "unknown"}`, s.label)} |       {s.label}
 * @mutate src/pages/profile/GiftCard.tsx | <ProfileTabHeader title={wordInLang("gc.title", "Gift card")} onBack={onBack} /> | <ProfileTabHeader title="Gift card" onBack={onBack} />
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
    expect(screen.getByText(/Envíe crédito para cualquier trabajo en Helpr/)).toBeTruthy();
    expect(screen.getByText("Nunca vence")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Usar este regalo" })).toBeTruthy();
    expect(screen.getByText("Listo para usar")).toBeTruthy();
    expect(screen.getByText("No disponible")).toBeTruthy();
    expect(screen.getByText("Ocasión")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cumpleaños" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/Never expires|Use this gift|Ready to use|Birthday|Occasion|Send credit/);
  });

  it("the tab's own lines go through the dictionary", () => {
    const page = src("src/pages/profile/GiftCard.tsx");
    for (const k of ["gc.title", "gc.amount", "gc.custom", "gc.range", "gc.note", "gc.continue", "gc.received", "gc.sent", "gc.receivedEmpty", "gc.sentEmpty"]) {
      expect(page, k).toContain(`wordInLang("${k}"`);
    }
    expect(src("src/pages/profile/giftCards/RecipientPicker.tsx")).toContain('wordInLang("gc.whoFor"');
  });
});
