/**
 * Fix queue 1203, packet Q4-25 (Messages and notifications), the findings the 12-3 build left open.
 * One test per finding, named with its id. Behaviour in real Postgres: src/test/pglite/q4-25Notices.pglite.mjs
 * (20261208010500: 19 PASS; NEW_MIGRATION=skip shows 9 FAIL).
 *
 * V-278: the first off-platform warning says what it looked like and counts itself ("This is your first warning."),
 *   with no em dash; the ladder (three rungs, 7-day review) is unchanged.
 * FTU-0545: the no-show warning says the poster reported it, what it means and how to answer, in the SQL notice and the
 *   create-notification template alike (so an older app's call is still an exact duplicate).
 * V-284: "Card saved" names the card and is not sent again for the same card.
 * FTU-0457: the inbox menu no longer offers a second "Archived" (the chip is the way in) and says "Select conversations".
 * FTU-0475: when the inbox's newest-messages window comes back full, the list says older conversations aren't shown yet.
 *
 * @mutate supabase/migrations/20261208010500_q4_25_notices_say_what_happened.sql | 'title', 'We hid your message', | 'title', 'Warning — keep it on Helpr',
 * @mutate supabase/migrations/20261208010500_q4_25_notices_say_what_happened.sql |   IF v_prev_pm IS NOT DISTINCT FROM p_payment_method THEN\n    RETURN;\n  END IF;\n | \n
 * @mutate supabase/functions/_shared/notification-templates.ts | : `The poster reported that you didn't show up for "${jobTitle(f)}". | : `You received a no-show warning for "${jobTitle(f)}".
 * @mutate src/components/messages/InboxMenus.tsx |           {wordInLang("msg.selectConversations", "Select conversations")} |           {wordInLang("msg.selectMessages", "Select messages")}
 * @mutate src/pages/messages/messagesData/loadConversations.ts |   markInboxWindow(windowRows.length >= INBOX_MESSAGE_WINDOW); |   markInboxWindow(false);
 * @mutate src/components/messages/ConversationListBody.tsx |           {!loading && !searchQuery.trim() && inboxWindowFull() && ( |           {false && (
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { NOTIFICATION_TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { NO_SHOW_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import { INBOX_MESSAGE_WINDOW, inboxWindowFull, markInboxWindow } from "@/pages/messages/messagesData/inboxWindow";

const REPO = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
const defs = effectiveDefs(join(REPO, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "");
const MIG = "20261208010500_q4_25_notices_say_what_happened.sql";

describe("Q4-25: notices that say what happened", () => {
  it("is not vacuous: the newest definitions are this packet's", () => {
    for (const fn of ["message_violation_ladder", "report_helper_no_show", "declutter_save_card"]) {
      expect(defs.get(fn)?.file, fn).toBe(MIG);
      expect(body(fn).length, fn).toBeGreaterThan(1000);
    }
  });

  it("V-278 the first off-platform warning says what it looked like, counts itself, and has no em dash", () => {
    const b = body("message_violation_ladder");
    expect(b).toContain("'title', 'We hid your message',");
    expect(b).toContain("'title', 'Your message wasn''t sent',");
    expect(b.match(/This is your first warning\. A second one is your final warning\./g)).toHaveLength(2);
    expect(b).toContain("phone number, email or a plan to pay outside Louisiana Helpr");
    expect(b).not.toContain("This is a warning; a second one is a final warning.");
    expect(b).not.toMatch(/—/);
    // The ladder itself is unchanged.
    expect(b).toContain("p_rungs                     => ARRAY['warning', 'final_warning', 'pending_ban_review']");
    expect(b).toContain("p_suspension_days           => 7");
    // Spanish for the new words.
    expect(noticeInSpanish("We hid your message")).toBe("Ocultamos su mensaje");
    expect(noticeInSpanish("Your message wasn't sent")).toBe("Su mensaje no se envió");
    const first = /'message', '(It looked like[^']*(?:''[^']*)*)'/.exec(b)?.[1].replace(/''/g, "'") ?? "";
    expect(first.length).toBeGreaterThan(100);
    expect(noticeInSpanish(first)).toMatch(/^Parecía un número de teléfono/);
  });

  it("FTU-0545 the no-show warning says who reported it, what it means and how to answer, the same in SQL and the template", () => {
    const built = NOTIFICATION_TEMPLATES.no_show_reported.build({
      job: { id: "J", title: "Mow two lawns", status: "open" },
      senderRole: "poster",
      noShowAction: "warning",
    } as unknown as Parameters<typeof NOTIFICATION_TEMPLATES.no_show_reported.build>[0]);
    const msg = built?.message ?? "";
    expect(msg).toBe('The poster reported that you didn\'t show up for "Mow two lawns". This is a final warning on your account. A second no-show report from a different poster restricts your account for 7 days. If you were there, email admin@louisianahelpr.com and tell us what happened.');
    const [before, after] = msg.split("Mow two lawns");
    const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;
    expect(body("report_helper_no_show")).toContain(`ELSE ${sq(before)} || COALESCE(NULLIF(btrim(v_job_title), ''), 'your job') || ${sq(after)} END`);
    // It matches the ladder: a first report is a final warning; a second from a different poster restricts for 7 days.
    expect(NO_SHOW_LADDER_SENTENCE).toMatch(/first report is a final warning, and a second one from a different person who posted a job restricts their account for 7 days/);
    expect(noticeInSpanish(msg)).toMatch(/^La persona que publicó el trabajo reportó que usted no se presentó a "Mow two lawns"\./);
  });

  it("V-284 Card saved names the card and is not sent again for the same card", () => {
    const b = body("declutter_save_card");
    expect(b).toContain("SELECT payment_method_id INTO v_prev_pm FROM public.declutter_buyer_cards WHERE user_id = p_user;");
    expect(b.indexOf("SELECT payment_method_id INTO v_prev_pm")).toBeLessThan(b.indexOf("INSERT INTO public.declutter_buyer_cards"));
    expect(b).toMatch(/IF v_prev_pm IS NOT DISTINCT FROM p_payment_method THEN\s+RETURN;/);
    expect(b).toContain("'We saved your ' || v_brand || ' ending in ' || p_last4 || ' so your next Declutter buy is quicker.");
    const tail = " so your next Declutter buy is quicker. It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.";
    expect(noticeInSpanish(`We saved your Visa ending in 4242${tail}`)).toMatch(/^Guardamos su Visa que termina en 4242 para que/);
    expect(noticeInSpanish(`We saved your card ending in 4242${tail}`)).toMatch(/^Guardamos su tarjeta que termina en 4242 para que/);
  });
});

describe("Q4-25: the inbox", () => {
  it("FTU-0457 the menu offers no second Archived and says Select conversations", () => {
    const menus = blankComments(read("src/components/messages/InboxMenus.tsx"));
    const views = menus.slice(menus.indexOf("function InboxViewItems"), menus.indexOf("export function InboxOptionsMenu"));
    expect(views.length).toBeGreaterThan(200);
    expect(views).not.toContain("msg.viewDeleted");
    expect(views).toContain('wordInLang("msg.selectConversations", "Select conversations")');
    expect(enMessages["msg.selectConversations"]).toBe("Select conversations");
    expect(esMessages["msg.selectConversations"]).toBe("Seleccionar conversaciones");
    // The Archived chip stays (owner-approved 2026-11-20): the one way in.
    expect(read("src/pages/messages/useMessageSections.tsx")).toContain('{ value: "archived", label: t("msg.filterArchived") }');
  });

  it("FTU-0475 a full inbox window is recorded and said under the list", () => {
    markInboxWindow(true);
    expect(inboxWindowFull()).toBe(true);
    markInboxWindow(false);
    expect(inboxWindowFull()).toBe(false);
    expect(INBOX_MESSAGE_WINDOW).toBe(200);
    const loader = blankComments(read("src/pages/messages/messagesData/loadConversations.ts"));
    expect(loader).toContain(".limit(INBOX_MESSAGE_WINDOW)");
    expect(loader).toContain("markInboxWindow(windowRows.length >= INBOX_MESSAGE_WINDOW);");
    const list = blankComments(read("src/components/messages/ConversationListBody.tsx"));
    expect(list).toContain("{!loading && !searchQuery.trim() && inboxWindowFull() && (");
    expect(list).toContain('{t("msg.olderNotShown")}');
    expect(enMessages["msg.olderNotShown"]).toBe("Older conversations aren't shown here yet.");
    expect(esMessages["msg.olderNotShown"]).toBe("Las conversaciones más antiguas todavía no se muestran aquí.");
  });
});
