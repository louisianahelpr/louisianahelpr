/**
 * Bank only (owner 2026-12-11: "All payouts go to their bank"). Helpr pays
 * Stripe's payout cost, members pay nothing to get paid, and nobody, on any
 * plan, can cash out early. This fails if instant cash-out comes back:
 *
 *  1. WORDS AND CALLS: no app source or member-facing server source (comments
 *     blanked) names an instant payout, in English or Spanish, or calls the
 *     instant-payout function. The only exceptions are HISTORY, exact both ways:
 *     how a PAST instant payout and its fee are shown and settled.
 *  2. SERVER: nothing asks Stripe for an instant payout. The only payout the
 *     app creates is a standard one to the bank (OWN-8, bankTransferSend.ts).
 *  3. PLANS: the perk is not in the matrix and no plan's bullets or tagline
 *     sell getting paid sooner.
 *  4. Where payout timing is explained, the words say the bank and never that
 *     it is free or costs nothing (owner 2026-12-11), in both languages.
 *
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |       {/* FTU-0672: the payout card's words | <button type="button">Instant cash out</button>{/* FTU-0672: the payout card's words
 * @mutate src/lib/i18n/esMoneyPages.ts |   "mny.w.notEnabled": | "mny.w.x": "Pagos instantáneos", "mny.w.notEnabled":
 * @mutate src/lib/subscriptionTiers.ts |     tagline: "A head start on new jobs", |     tagline: "Faster payouts",
 * @mutate supabase/functions/_shared/bankTransferSend.ts |         method: "standard", |         method: "instant",
 * @mutate supabase/functions/cash-out-credits/index.ts | transfer = await stripe.transfers.create( | await stripe.payouts.create({ amount: 1, currency: "usd" });\n      transfer = await stripe.transfers.create(
 * @mutate src/lib/i18n/enMoneyPages.ts | Your bank shows it within 2 business days.", | Your bank shows it within 2 business days. Sending it to your bank is free.",
 * @mutate src/lib/i18n/esMoneyPages.ts | Su banco lo muestra en un plazo de 2 días hábiles.", | Su banco lo muestra en un plazo de 2 días hábiles. Sin costo.",
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { TIER_ORDER, TIER_PERK_MATRIX } from "../../supabase/functions/_shared/tierPerks";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { tierConfig } from "@/components/profile/subscriptionTab/tierConfig";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

/** Instant payout / cash-out / pay / transfer in either language, spaced, hyphenated or run together. */
const INSTANT = new RegExp(
  [
    String.raw`\binstant(?:ly)?[\s_-]*(?:payouts?|pay\b|cash|transfers?|deposits?)`,
    String.raw`\b(?:cash\s?out|payouts?|get paid|paid out)\s+(?:instantly|early|faster|in minutes|right away)`,
    String.raw`\bfaster\s+pay(?:outs?)?\b`,
    String.raw`\b(?:pagos?|retiros?|cobros?|retirar|cobrar)\s+(?:instant[áa]ne[oa]s?|al instante|de inmediato)`,
    // The component family that used to carry it.
    String.raw`InstantPayout|instantPayout`,
  ].join("|"),
  "i",
);

/**
 * Where a PAST instant payout is still named, and why. Number of lines, exact
 * both ways: a new line anywhere, here included, fails until it is looked at.
 */
const HISTORY: Record<string, { lines: number; why: string }> = {
  "src/lib/i18n/enMoneyPages.ts": { lines: 3, why: "the payout history rows of a past instant cash-out, its fee, and the fee returned" },
  "src/lib/i18n/esMoneyPages.ts": { lines: 3, why: "the same three history rows in Spanish" },
};

const tracked = (...paths: string[]) =>
  execFileSync("git", ["ls-files", ...paths], { encoding: "utf8" }).split("\n").filter(Boolean);
const isSource = (f: string) =>
  /\.(ts|tsx|mjs)$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && !f.startsWith("src/test/") && !f.startsWith("src/integrations/");
const code = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("instant cash-out is gone from every member screen", () => {
  const files = tracked("src").filter(isSource);

  it("no app source names it or calls it, except the exact history rows", () => {
    expect(files.length).toBeGreaterThan(1000); // inventory floor
    const hits: Record<string, number> = {};
    for (const f of files) {
      const n = code(f).split("\n").filter((l) => INSTANT.test(l)).length;
      if (n) hits[f] = n;
    }
    expect(hits).toEqual(Object.fromEntries(Object.entries(HISTORY).map(([f, h]) => [f, h.lines])));
  });

  it("the pattern catches the old words and lets ordinary ones through", () => {
    for (const bad of ["Instant Payouts", "Instant cash out", "instant-payout", "Subscribe to unlock instant payouts", "Faster payouts", "cash out instantly", "Pagos instantáneos", "Retiro al instante", "InstantPayoutDialog"]) {
      expect(INSTANT.test(bad), bad).toBe(true);
    }
    for (const ok of ["Cash out to your bank", "Aceptada al instante", "Instant book", "goes to your bank on its own", "Payouts are on"]) {
      expect(INSTANT.test(ok), ok).toBe(false);
    }
  });
});

describe("no server code can send money early, or offers to", () => {
  const files = tracked("supabase/functions").filter((f) => isSource(f) && f.endsWith(".ts"));

  it("one module creates a payout, a STANDARD one to the bank; nothing asks for an instant one", () => {
    expect(files.length).toBeGreaterThan(150);
    // OWN-8 (owner 2026-12-11): the bank transfer (send-to-bank and the hourly free sweep) is the only payout the
    // app creates; Stripe's own schedule pays everything else. Exact, both ways.
    const makers = files.filter((f) => /\.payouts\s*\.create\s*\(/.test(code(f)));
    expect(makers).toEqual(["supabase/functions/_shared/bankTransferSend.ts"]);
    expect(code(makers[0])).toMatch(/method:\s*"standard"/);
    expect(files.filter((f) => /method:\s*["']instant["']/.test(code(f)))).toEqual([]);
  });

  it("no email template, notice or support answer promises it", () => {
    const member = files.filter((f) => /email-templates\/|notice|Notice|notification|helpKnowledge|supportAi|Email/.test(f));
    expect(member.length).toBeGreaterThan(20);
    expect(member.filter((f) => INSTANT.test(code(f)))).toEqual([]);
  });
});

describe("no plan sells getting paid sooner", () => {
  it("the perk is not in the matrix, and no bullet, tagline or card line names it", () => {
    expect(TIER_ORDER.length).toBeGreaterThan(4);
    for (const tier of TIER_ORDER) {
      expect(Object.keys(TIER_PERK_MATRIX[tier]), tier).not.toContain("instantPayout");
      const words = [TIER_PERKS[tier].tagline, ...TIER_PERKS[tier].featureBullets];
      for (const w of words) expect(w, tier).not.toMatch(/payout|cash.?out|paid (sooner|early|fast)/i);
    }
    for (const card of tierConfig) {
      for (const w of [card.forWhom, ...card.features]) expect(w, card.id).not.toMatch(/payout|cash.?out/i);
    }
  });
});

/** "Free" or "no cost" said of getting paid, in either language. */
const FREE_PAY = /\b(free|no fees?|no cost|costs? nothing|gratis|sin (?:costo|cargo|tarifa))\b/i;

describe("where payout timing is explained, it says the bank and never that it is free", () => {
  it("the payout card, in English and Spanish", () => {
    for (const k of ["mny.ps.pt3", "mny.ps.autoRun"] as const) {
      expect(enMoneyPages[k], k).toMatch(/bank/);
      expect(esMoneyPages[k], k).toMatch(/banco/);
      expect(enMoneyPages[k], k).not.toMatch(FREE_PAY);
      expect(esMoneyPages[k], k).not.toMatch(FREE_PAY);
    }
  });

  it("the Help Center's pay answers, in English and Spanish", () => {
    const en = FAQ_SECTIONS.flatMap((s) => s.items).filter((i) => /get paid|my pay\b/i.test(i.q));
    const es = FAQ_SECTIONS_ES.flatMap((s) => s.items).filter((i) => /me pagan|mi pago/i.test(i.q));
    expect(en.length).toBeGreaterThan(0);
    expect(es.length).toBeGreaterThan(0);
    for (const i of [...en, ...es]) expect(i.a, i.q).not.toMatch(FREE_PAY);
  });

  it("the pattern catches a free claim", () => {
    for (const bad of ["Sending it to your bank is free.", "no fees", "Enviarlo a su banco es gratis.", "sin costo"]) expect(bad).toMatch(FREE_PAY);
  });
});
