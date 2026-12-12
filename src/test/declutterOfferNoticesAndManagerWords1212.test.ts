/**
 * Declutter fix round 2 (12-12):
 * - FTU-0875: the offer and counteroffer notices use the offer card's button words ("Accept", "Say no",
 *   "Answer with a price"), in the NEWEST definitions of declutter_make_offer and declutter_respond_offer, and the
 *   Spanish notice list translates the new words. Backend proof: src/test/pglite/ftu0875OfferNoticesMatchButtons.pglite.mjs (3x).
 * - FTU-1221: the manager cards say what the button does ("Change what Dana handles"), the manager's own tab is
 *   "My share", and the messages part says it covers buyers' questions too.
 *
 * @mutate supabase/migrations/20261212190000_ftu0875_offer_notices_match_the_buttons.sql | THEN format('%s offered $%s on "%s". Accept, say no or answer with a price within 48 hours.', | THEN format('%s offered $%s on "%s". Accept, decline or send a different price within 48 hours.',
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.mgr.changeParts": "Change what {name} handles", | "dsl.mgr.changeParts": "Change parts",
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.mgr.mine": "My share", | "dsl.mgr.mine": "Mine",
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.mgr.part.messages": "Questions and messages", | "dsl.mgr.part.messages": "Messages",
 * - FTU-1251 (part): the saved-draft step form is titled "Give it away" for a free draft, as the one screen is.
 * @mutate src/components/declutter/DeclutterSellView.tsx | <AppPage title={tr(form.free ? "sf.giveItAway" : "sf.sellAnItem")} onBack={back} narrow> | <AppPage title={tr("sf.sellAnItem")} onBack={back} narrow>
 * - FTU-1174: the "The seller said no" refund notice names the order's button, "Ask us to decide" (drf.askUs).
 *   Backend proof: src/test/pglite/ftu1174RefundNoNoticeNamesButton.pglite.mjs (3x).
 * @mutate supabase/migrations/20261212190100_ftu1174_refund_no_notice_names_the_button.sql | tap Ask us to decide on your order within 24 hours. | report a problem within 24 hours and our team decides.
 * @mutate src/components/declutter/ManagerPanel.tsx | {t("dsl.mgr.changeParts", { name })} | {t("dsl.mgr.changeParts")}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const flat = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");
const NOW = "Accept, say no or answer with a price within 48 hours.";

describe("FTU-0875: offer notices use the offer card's words", () => {
  it("the card's buttons are the words the notices name", () => {
    expect(enDeclOffers["dof.sayNo"]).toBe("Say no");
    expect(enOfferCards["dof.answerPrice"]).toBe("Answer with a price");
  });

  for (const fn of ["declutter_make_offer", "declutter_respond_offer"]) {
    it(`${fn}: every 48-hour offer notice says ${NOW}`, () => {
      const body = flat(fn);
      expect(body.length).toBeGreaterThan(3000);
      const now = body.split(NOW).length - 1;
      expect(now).toBeGreaterThan(1);
      expect(body).not.toContain("decline or send a different price");
    });
  }

  it("the Spanish notice list translates the new words", () => {
    expect(noticeInSpanish(`Ann S. offered $40.00 on "Oak lamp". ${NOW}`))
      .toBe('Ann S. ofreció $40.00 por "Oak lamp". Acepte, diga que no o responda con un precio en menos de 48 horas.');
    expect(noticeInSpanish(`You got a $45.00 counteroffer on "Oak lamp". ${NOW}`))
      .toBe('Recibió una contraoferta de $45.00 por "Oak lamp". Acepte, diga que no o responda con un precio en menos de 48 horas.');
  });
});

describe("FTU-1221: manager card words", () => {
  it("say what each control does", () => {
    expect(enDeclSell["dsl.mgr.changeParts"]).toBe("Change what {name} handles");
    expect(enDeclSell["dsl.mgr.mine"]).toBe("My share");
    expect(enDeclSell["dsl.mgr.part.messages"]).toBe("Questions and messages");
    const panel = blankComments(readFileSync(resolve(__dirname, "../components/declutter/ManagerPanel.tsx"), "utf8"));
    expect(panel).toContain('t("dsl.mgr.changeParts", { name })');
  });
});

describe("FTU-1251: the saved-draft step form's title follows Free", () => {
  it("titles a free draft 'Give it away'", () => {
    const view = blankComments(readFileSync(resolve(__dirname, "../components/declutter/DeclutterSellView.tsx"), "utf8"));
    expect(view.length).toBeGreaterThan(2000);
    expect(view).toContain('<AppPage title={tr(form.free ? "sf.giveItAway" : "sf.sellAnItem")} onBack={back} narrow>');
  });
});

describe("FTU-1174: the refund 'no' notice names the button the buyer taps", () => {
  it("declutter_answer_refund (newest) says 'tap Ask us to decide', the button's words, in Spanish too", () => {
    expect(enDeclRefund["drf.askUs"]).toBe("Ask us to decide");
    const body = flat("declutter_answer_refund");
    expect(body.length).toBeGreaterThan(3000);
    const msg = "The seller didn''t agree to a refund. If you still think something is wrong, tap Ask us to decide on your order within 24 hours.";
    expect(body).toContain(msg);
    expect(body).not.toContain("report a problem within 24 hours and our team decides");
    expect(noticeInSpanish(msg.replace("''", "'"))).toMatch(/toque Pedirnos que decidamos en su pedido/);
  });
});
