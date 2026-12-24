/**
 * Declutter first-time-user audit 12-11, lane L8 (chat, notification, return, trade and question polish). Word
 * changes, pinned in English and Spanish, plus the one email-link change. The order chat's cancelled line and quick
 * replies (FTUD-259/260) are rendered in src/components/declutter/declutterOrderTalk.test.tsx; the buyer's return
 * day line (FTUD-268) in q4-46.test.tsx; the question label (FTUD-325) in declutterQuestions.test.tsx.
 *
 * @mutate supabase/functions/send-notification-email/index.ts | ${category?.startsWith('declutter_') ? '&show=declutter' : ''} |
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import { enReport } from "@/lib/i18n/enReport";
import { esReport } from "@/lib/i18n/esReport";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enGuest } from "@/lib/i18n/enGuest";
import { esGuest } from "@/lib/i18n/esGuest";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enQuestions } from "@/lib/i18n/enQuestions";
import { esQuestions } from "@/lib/i18n/esQuestions";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("FTUD L8 copy", () => {
  it("FTUD-260/261: the order chat's empty line, quick replies and meetup tip (en + es)", () => {
    expect(enChatParts["cp.ot.none"]).toBe("Say hi, or ask about pickup.");
    expect(esChatParts["cp.ot.none"]).toBe("Salude, o pregunte por la recogida.");
    for (const k of ["cp.ot.qr.label", "cp.ot.qr.onMyWay", "cp.ot.qr.running", "cp.ot.qr.here", "cp.ot.qr.stillGood"] as const) {
      expect(enChatParts[k]).toBeTruthy();
      expect(esChatParts[k]).toBeTruthy();
      expect(esChatParts[k]).not.toBe(enChatParts[k]);
    }
    expect(enChatParts["cp.ot.rule"]).toContain("Meeting up? Pick a busy public place in daylight.");
    expect(enChatParts["cp.ot.rule"]).not.toMatch(/Keep payment in the app/);
    expect(esChatParts["cp.ot.rule"]).toContain("Elijan un lugar público con gente, de día.");
  });

  it("FTUD-262: a Declutter email's Manage notifications link opens the Declutter group", () => {
    const src = read("supabase/functions/send-notification-email/index.ts");
    expect(src).toContain("const prefsUrl = `${siteUrl}/profile?tab=notifications${category?.startsWith('declutter_') ? '&show=declutter' : ''}`");
    // The caller passes the notice's category through.
    expect(src).toMatch(/jobMatchStopUrl,\s*category,\s*\)/);
  });

  it("FTUD-269: the why-it-came-to-us note says the return deadline, not 3 days", () => {
    expect(enDeclSell["dpr.why.noReturn"]).toMatch(/by the return deadline$/);
    expect(esDeclSell["dpr.why.noReturn"]).toMatch(/antes de la fecha límite de devolución$/);
    expect(`${enDeclSell["dpr.why.noReturn"]} ${esDeclSell["dpr.why.noReturn"]}`).not.toMatch(/3 days|3 días/);
  });

  it("FTUD-270: the report receipt is plain, and the ended chat links straight to Contact support", () => {
    expect(enReport["rep.inQueue"]).toBe("We got it. Our team reads every report and decides what happens to the {noun}. We won't tell the other person it was you.");
    expect(esReport["rep.inQueue"]).toMatch(/^Lo recibimos\./);
    expect(`${enReport["rep.inQueue"]} ${esReport["rep.inQueue"]}`).not.toMatch(/queue|admin|fila|administrador|—/);
    expect(read("src/components/declutter/DeclutterOrderTalk.tsx")).toContain('<Link to="/support" className="link-standard font-semibold" data-order-talk-help="">');
  });

  it("FTUD-321: a guest is told what a trade is before signing up", () => {
    expect(enGuest["g.trades"]).toBe("Swap one of your things for this, no money. Sign up and list an item to offer a trade.");
    expect(esGuest["g.trades"]).toMatch(/^Cambie una de sus cosas por esta, sin dinero\./);
  });

  it("FTUD-322: the trade no-show line speaks of the trade and both items", () => {
    expect(enDeclBuy["dbk.remindTrade"]).toContain("the trade is cancelled, both items go back up, and you get a strike.");
    expect(esDeclPanels["dbk.remindTrade"]).toContain("los dos artículos vuelven a publicarse");
  });

  it("FTUD-324/325: the suggestion note says post, and an unanswered question says a neighbor asked it", () => {
    expect(enQuestions["dq.ai.fromChoice"]).toBe("Written from your answer. Check it before you post.");
    expect(esQuestions["dq.ai.fromChoice"]).toMatch(/antes de publicarla\.$/);
    expect(enQuestions["dq.asked"]).toBe("Asked by a neighbor");
    expect(esQuestions["dq.asked"]).toBe("Preguntó un vecino");
  });

  it("no em dash in any changed line", () => {
    const lines = [enChatParts["cp.ot.rule"], esChatParts["cp.ot.rule"], enChatParts["cp.ot.helpLink"], esChatParts["cp.ot.helpLink"],
      enGuest["g.trades"], esGuest["g.trades"], enDeclBuy["dbk.remindTrade"], esDeclPanels["dbk.remindTrade"]];
    for (const l of lines) {
      expect(l.length, l).toBeGreaterThan(8);
      expect(l).not.toMatch(/—/);
    }
  });
});
