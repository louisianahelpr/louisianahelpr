/**
 * FTUD M4 (first-time-user Declutter walk 12-11): the sell flow's single, bulk and moving fixes, proved on the code
 * the screens read. Each case fails on the code before the fix.
 *
 * @mutate src/lib/declutter/sellerDefaults.ts | freeAfterDays: null, handovers: ["porch"], acceptsOffers: true }; | freeAfterDays: null, handovers: ["porch"], acceptsOffers: true, drops: true };
 * @mutate src/lib/i18n/enListingParts.ts | "lp.bc.noWords": "This one has no words yet. Tap Write my listing, | "lp.bc.noWords": "This one has no words yet. Tap Write it for me,
 * @mutate src/lib/i18n/esListingParts.ts | "lp.bc.noWords": "Este aún no tiene texto. Toque Escribir mi publicación, | "lp.bc.noWords": "Este aún no tiene texto. Toque Escríbalo por mí,
 * @mutate src/lib/declutter/bunch.ts |   return timeLeft((Math.max(0, total - done) * AI_CHECK_GAP_MS) / 1000); |   return "";
 * @mutate src/components/declutter/ManagerPanel.tsx | url: `${getPublicSiteUrl()}/signup` | url: getPublicSiteUrl()
 * @mutate src/components/declutter/DeclutterPriceHint.tsx | data-price-guide=""> | data-price-guide="" hidden>
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import * as bunch from "@/lib/declutter/bunch";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enAiDraft } from "@/lib/i18n/enAiDraft";
import { esAiDraft } from "@/lib/i18n/esAiDraft";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const code = (f: string) => blankComments(readFileSync(resolve(__dirname, f), "utf8"));
const en = { ...enListingParts, ...enAiDraft, ...enDeclSell, ...enDeclPanels } as Record<string, string>;
const es = { ...esListingParts, ...esAiDraft, ...esDeclSell, ...esDeclPanels } as Record<string, string>;

describe("FTUD-85: price drops start off", () => {
  it("a seller with no saved setup gets no nightly drops until they turn them on", () => {
    expect(SELLER_DEFAULTS.drops).toBe(false);
  });
  it("the switch says what it does, plainly, in both languages", () => {
    expect(en["lp.dropsSwitch"]).toBe("Lower the price each night if it doesn't sell");
    expect(es["lp.dropsSwitch"]).toBe("Bajar el precio cada noche si no se vende");
  });
});

describe("FTUD-92: the empty card names the button it means", () => {
  it("EN and ES both say the real button's words", () => {
    expect(en["lp.bc.noWords"]).toContain(en["aid.write"]);
    expect(es["lp.bc.noWords"]).toContain(es["aid.write"]);
  });
});

describe("FTUD-94: About N minutes left while photos are read", () => {
  it("works it out from the photos still to read", () => {
    const fn = (bunch as Record<string, unknown>).sortTimeLeftLine as ((d: number, t: number) => string) | undefined;
    expect(typeof fn).toBe("function");
    expect(fn!(0, 40)).toMatch(/^About \d+ minutes left\.$/);
  });
});

describe("FTUD-97: a friend who isn't a member yet", () => {
  it("has an invite line, EN and ES, and the picker sends the sign-up link", () => {
    for (const k of ["dsl.mgr.notMember", "dsl.mgr.invite", "dsl.mgr.inviteText"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
    }
    const src = code("ManagerPanel.tsx");
    expect(src).toContain("data-manager-invite-send");
    expect(src).toContain("url: `${getPublicSiteUrl()}/signup`");
  });
});

describe("FTUD-98: a seller still gets a price guide with no nearby sales", () => {
  it("one plain guide line, never a made-up number, EN and ES", () => {
    expect(en["dp.hintGuide"]).toBeTruthy();
    expect(es["dp.hintGuide"]).toBeTruthy();
    expect(en["dp.hintGuide"]).not.toMatch(/\$\d/);
    const src = code("DeclutterPriceHint.tsx");
    expect(src).toContain('data-price-guide="">');
    expect(src).toContain('if (buyer || place !== "near_you" || !settled) return null;');
  });
});
