/**
 * Fix queue 1203, packet Q4-25 (Messages and notifications), the findings the 12-3 build left open.
 * One test per finding, named with its id. Behaviour in real Postgres: src/test/pglite/q4-25Notices.pglite.mjs
 * (20261209122156: 22 PASS; NEW_MIGRATION=skip shows 11 FAIL).
 *
 * V-278: the first off-platform warning says what it looked like and counts itself ("This is your first warning."),
 *   with no em dash; the ladder (three rungs, 7-day review) is unchanged.
 * FTU-0545: the no-show warning says the person who posted the job reported it, what it means and how to answer, in the SQL notice and the
 *   create-notification template alike (so an older app's call is still an exact duplicate).
 * V-284: "Card saved" names the card and is not sent again for the same card.
 * FTU-0457: the inbox menu no longer offers a second "Archived" (the chip is the way in) and says "Select conversations".
 * FTU-0475: when the inbox's newest-messages window comes back full, the list says older conversations aren't shown yet,
 *   under search results too; opening the Archived chip reads the inbox again (useArchivedRefetch), as the removed
 *   menu item did.
 * FTU-0457 review: the hamburger's comment no longer claims it opens Recently Deleted or is the only way back.
 * Second review (12-09): FTU-0457's "Any status" / Active strip and radio pair, FTU-0475's note placement and V-278's
 *   toasts are rendered in q4-25-inbox.test.tsx. V-258 is below.
 *
 * @mutate supabase/migrations/20261209122156_q4_25_notices_say_what_happened.sql | 'title', 'We hid your message', | 'title', 'Warning — keep it on Helpr',
 * @mutate supabase/migrations/20261209122156_q4_25_notices_say_what_happened.sql |   IF v_prev_pm IS NOT DISTINCT FROM p_payment_method\n |   IF false\n
 * @mutate supabase/migrations/20261209122156_q4_25_notices_say_what_happened.sql |      OR (p_last4 ~ '^[0-9]{4}$' AND v_prev_last4 = p_last4 |      OR (false AND v_prev_last4 = p_last4
 * @mutate supabase/functions/_shared/notification-templates.ts | A second no-show report from a different person who posted a job restricts | A second no-show report from a different poster restricts
 * @mutate supabase/functions/_shared/notification-templates.ts | : `The person who posted the job reported that you didn't show up for "${jobTitle(f)}". | : `You received a no-show warning for "${jobTitle(f)}".
 * @mutate src/components/messages/InboxMenus.tsx |           {wordInLang("msg.selectConversations", "Select conversations")} |           {wordInLang("msg.selectMessages", "Select messages")}
 * @mutate src/pages/messages/messagesData/loadConversations.ts |   markInboxWindow(windowRows.length >= INBOX_MESSAGE_WINDOW); |   markInboxWindow(false);
 * @mutate src/pages/messages/useArchivedRefetch.ts |     if (opened && userId) void loadConversations(userId); |     if (false) void loadConversations(userId ?? "");
 * @mutate src/components/messages/useConversationListState.ts |   useArchivedRefetch(archivedView, userId, loadConversations); |   void 0;
 * @mutate src/pages/messages/useTwoPane.ts | export const MESSAGES_LIST_PANE_CLASS = "w-[360px] min-[1300px]:w-[480px]"; | export const MESSAGES_LIST_PANE_CLASS = "w-[360px] min-[1300px]:w-[420px]";
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useArchivedRefetch } from "@/pages/messages/useArchivedRefetch";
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
import {
  CHAT_PANE_FLOOR_PX,
  MESSAGES_LIST_PANE_CLASS,
  MESSAGES_LIST_PANE_WIDE_FROM,
  MESSAGES_LIST_PANE_WIDE_PX,
  TWO_PANE_CHROME_PX,
} from "@/pages/messages/useTwoPane";

const REPO = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
const defs = effectiveDefs(join(REPO, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "");
const MIG = "20261209122156_q4_25_notices_say_what_happened.sql";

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
    const first = /'message', '(Your message was hidden from the other person because it looked like[^']*(?:''[^']*)*)'/.exec(b)?.[1].replace(/''/g, "'") ?? "";
    expect(first.length).toBeGreaterThan(100);
    expect(noticeInSpanish(first)).toMatch(/^Su mensaje se ocultó a la otra persona porque parecía un número de teléfono/);
    const refused = /'message', '(Your message was blocked because it looked like[^']*(?:''[^']*)*)'/.exec(b)?.[1].replace(/''/g, "'") ?? "";
    expect(refused.length).toBeGreaterThan(100);
    expect(noticeInSpanish(refused)).toMatch(/^Su mensaje fue bloqueado porque parecía un número de teléfono/);
    // V-278 review: the shared parity guards need "hidden from the other person" / "blocked", with no '' escape.
    expect(first).not.toContain("'");
    expect(refused).not.toContain("'");
  });

  it("FTU-0545 the no-show warning says who reported it, what it means and how to answer, the same in SQL and the template", () => {
    const built = NOTIFICATION_TEMPLATES.no_show_reported.build({
      job: { id: "J", title: "Mow two lawns", status: "open" },
      senderRole: "poster",
      noShowAction: "warning",
    } as unknown as Parameters<typeof NOTIFICATION_TEMPLATES.no_show_reported.build>[0]);
    const msg = built?.message ?? "";
    expect(msg).toBe('The person who posted the job reported that you didn\'t show up for "Mow two lawns". This is a final warning on your account. A second no-show report from a different person who posted a job restricts your account for 7 days. If you were there, email admin@louisianahelpr.com and tell us what happened.');
    const [before, after] = msg.split("Mow two lawns");
    const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;
    expect(body("report_helper_no_show")).toContain(`ELSE ${sq(before)} || COALESCE(NULLIF(btrim(v_job_title), ''), 'your job') || ${sq(after)} END`);
    // It matches the ladder: a first report is a final warning; a second from a different poster restricts for 7 days.
    expect(NO_SHOW_LADDER_SENTENCE).toMatch(/first report is a final warning, and a second one from a different person who posted a job restricts their account for 7 days/);
    // No back-office word: "poster" is never shown to the Helpr.
    expect(msg).not.toMatch(/\bposter\b/i);
    expect(noticeInSpanish(msg)).toMatch(/^La persona que publicó el trabajo reportó que usted no se presentó a "Mow two lawns"\./);
  });

  it("V-284 Card saved names the card and is not sent again for the same card", () => {
    const b = body("declutter_save_card");
    expect(b).toContain("SELECT payment_method_id, lower(brand), last4 INTO v_prev_pm, v_prev_brand, v_prev_last4");
    expect(b.indexOf("INTO v_prev_pm, v_prev_brand, v_prev_last4")).toBeLessThan(b.indexOf("INSERT INTO public.declutter_buyer_cards"));
    // Stripe makes a new pm_ id each time the same card is typed into a new Checkout: same brand + last 4 is the same card.
    expect(b).toMatch(/IF v_prev_pm IS NOT DISTINCT FROM p_payment_method\s+OR \(p_last4 ~ '\^\[0-9\]\{4\}\$' AND v_prev_last4 = p_last4\s+AND v_prev_brand IS NOT DISTINCT FROM lower\(left\(p_brand, 20\)\)\) THEN\s+RETURN;/);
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

  it("FTU-0457 the hamburger's note names the Archived chip as the way back, not Recently Deleted", () => {
    const raw = read("src/components/messages/InboxMenus.tsx");
    const note = raw.slice(raw.indexOf("/* Hamburger"), raw.indexOf("export function InboxOptionsMenu"));
    expect(note.length).toBeGreaterThan(100);
    expect(note).not.toMatch(/Recently Deleted|Recently deleted|only route back/);
    expect(note).toContain("Archived chip");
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
    // Under the rows and under the no-matches line (second review): placement is rendered in q4-25-inbox.test.tsx.
    expect(list.match(/<InboxWindowNote \/>/g)).toHaveLength(2);
    const note = blankComments(read("src/components/messages/InboxWindowNote.tsx"));
    expect(note).toContain("if (!inboxWindowFull()) return null;");
    expect(note).toContain('{t("msg.olderNotShown")}');
    expect(enMessages["msg.olderNotShown"]).toBe("Older conversations aren't shown here yet.");
    expect(esMessages["msg.olderNotShown"]).toBe("Las conversaciones más antiguas todavía no se muestran aquí.");
  });

  it("FTU-0475 opening the Archived chip reads the inbox again, once per opening", () => {
    const load = vi.fn(async () => undefined);
    const { rerender } = renderHook(({ on, uid }: { on: boolean; uid: string | null }) => useArchivedRefetch(on, uid, load), {
      initialProps: { on: false, uid: "u1" },
    });
    expect(load).not.toHaveBeenCalled();
    rerender({ on: true, uid: "u1" });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("u1");
    rerender({ on: true, uid: "u1" });
    expect(load).toHaveBeenCalledTimes(1);
    rerender({ on: false, uid: "u1" });
    rerender({ on: true, uid: "u1" });
    expect(load).toHaveBeenCalledTimes(2);
    // Signed out: nothing to read.
    rerender({ on: false, uid: null });
    rerender({ on: true, uid: null });
    expect(load).toHaveBeenCalledTimes(2);
    // And the inbox list wires it to the chip's view (archivedView is section === "archived", Messages.tsx).
    expect(blankComments(read("src/components/messages/useConversationListState.ts"))).toContain("useArchivedRefetch(archivedView, userId, loadConversations);");
    expect(read("src/pages/messages/Messages.tsx")).toContain("archivedView={inbox.archivedView}");
  });
});

describe("V-258: the desktop list is wide enough to read a job title", () => {
  it("V-258 from 1300px the list pane is 480px, and the chat still keeps its 480px floor there", () => {
    expect(MESSAGES_LIST_PANE_WIDE_PX).toBe(480);
    expect(MESSAGES_LIST_PANE_CLASS).toBe(`w-[360px] min-[${MESSAGES_LIST_PANE_WIDE_FROM}px]:w-[480px]`);
    // The narrowest width that gets the wide list leaves the chat its floor; at 1440 the chat keeps 662px.
    expect(MESSAGES_LIST_PANE_WIDE_FROM - TWO_PANE_CHROME_PX - MESSAGES_LIST_PANE_WIDE_PX).toBeGreaterThanOrEqual(CHAT_PANE_FLOOR_PX);
    expect(1440 - TWO_PANE_CHROME_PX - MESSAGES_LIST_PANE_WIDE_PX).toBeGreaterThan(600);
  });
});
