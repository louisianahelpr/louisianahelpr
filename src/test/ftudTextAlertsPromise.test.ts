/**
 * FTUD-148 (Declutter first-time-user audit 12-11): the Text alerts card promised "new messages", but a Declutter order
 * chat is never texted: sms_kind_for gives 'message' only to the job chat's 'message' type, and the order chat's notice
 * is 'declutter_sales' "New message about your order", which no line of sms_kind_for maps. The card now says job
 * messages, and that Declutter order chats come in the app and by email, in English and Spanish. The second test reads
 * the NEWEST sms_kind_for, so the words fail the day a Declutter chat starts being texted without the card changing.
 *
 * @mutate src/lib/i18n/enNotifPrefs.ts | and new job messages. Declutter order chats are not texted; they come in the app and by email. | and new messages.
 * @mutate src/lib/i18n/esNotifPrefs.ts | y mensajes nuevos de trabajos. Los chats de pedidos de Declutter no se envían por texto; llegan en la app y por correo. | y mensajes nuevos.
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

describe("FTUD-148: Text alerts promise only what is texted", () => {
  it("the card says job messages, and that Declutter order chats are not texted (EN + ES)", () => {
    expect(enNotifPrefs["np.sms.what"]).toContain("and new job messages. Declutter order chats are not texted; they come in the app and by email.");
    expect(enNotifPrefs["np.sms.what"]).not.toMatch(/, and new messages\./);
    expect(esNotifPrefs["np.sms.what"]).toContain("mensajes nuevos de trabajos. Los chats de pedidos de Declutter no se envían por texto");
    expect(enNotifPrefs["np.sms.what"]).not.toMatch(/—/);
  });

  it("the newest sms_kind_for still texts no Declutter order chat notice", () => {
    const def = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("sms_kind_for");
    expect(def).toBeTruthy();
    const body = blankSqlComments(def?.stmt ?? "");
    expect(body.length).toBeGreaterThan(500);
    expect(body).toContain("WHEN p_type = 'message' THEN 'message'");
    expect(body).not.toContain("New message about your order");
    expect(body).not.toContain("New message about a delivery");
  });
});
