/**
 * FTUD-147 / FTUD-149 / FTUD-150 (Declutter first-time-user audit 12-11): Declutter chat alerts.
 * Behaviour of the SQL is proved in PGlite (src/test/pglite/ftudDeclutterChatAlerts.pglite.mjs); this guard holds the
 * newest definitions, the email switch, the Spanish shapes and the Settings words to it.
 *
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql | '/declutter?tab=deliver' \|\| CASE WHEN t.source_kind = 'declutter_delivery' THEN '&delivery_talk=' \|\| t.id::text ELSE '' END | '/declutter?tab=deliver'
 * @mutate supabase/migrations/20261212072719_declutter_chat_push_switch_in_type_map.sql |          'Unread message', 'messages') |          'Unread message', 'declutter_sales')
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |            m.title_pref_columns ->> p_title,\n |            NULL::text,\n
 * @mutate supabase/functions/_shared/notificationTypes.ts | ? NOTIFICATION_TYPE_MAP.message.prefCol : null | ? null : null
 * @mutate supabase/functions/send-notification-email/index.ts |     const prefColumn = declutterChatEmailPrefCol(type, title) ?? mapping.prefCol |     const prefColumn = mapping.prefCol
 * @mutate supabase/functions/_shared/noticeEs.ts |   ['{name} wrote to you about "{q}". Reply when you get a chance.', '{name} le escribió sobre "{q}". Responda cuando pueda.'], |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { declutterChatEmailPrefCol, DECLUTTER_CHAT_TITLES } from "../../supabase/functions/_shared/notificationTypes";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const defs = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");
const read = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));

describe("FTUD-150: a delivery chat alert opens the chat", () => {
  it("the newest helpr_task_send_message links each Declutter side with &delivery_talk=<task>", () => {
    const b = body("helpr_task_send_message");
    expect(b.length).toBeGreaterThan(1000);
    expect(b).toContain("'/declutter?tab=deliver' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&delivery_talk=' || t.id::text ELSE '' END");
    expect(b.match(/'&order=' \|\| t\.source_id::text \|\| '&delivery_talk=' \|\| t\.id::text/g)?.length).toBe(2);
  });

  it("the Declutter page opens the chat from ?delivery_talk=, outside the gate", () => {
    const page = read("src/pages/declutter/DeclutterPage.tsx");
    const close = page.indexOf("</DeclutterGate>");
    const mount = page.search(/<DeliveryTalkFromLink\s*\/>/);
    expect(close).toBeGreaterThan(0);
    expect(mount).toBeGreaterThan(close);
    expect(page).toContain('params.get("delivery_talk")');
    expect(read("src/components/declutter/DeliveryTalk.tsx")).toMatch(/export function DeliveryTalkFromLink\(\)[\s\S]*params\.get\("delivery_talk"\)[\s\S]*<DeliveryTalkSheet key=\{taskId\} taskId=\{taskId\}/);
  });
});

describe("FTUD-147: Declutter chat alerts follow New messages", () => {
  // 20261212072719: the rule lives in the type map (title_pref_columns), not in the gate (declutterPushRouting).
  it("the newest push gate reads a title's own switch from the type map", () => {
    const b = body("fan_out_push_on_notification");
    expect(b.length).toBeGreaterThan(1000);
    // 20261228053333: through notification_pref_column, which reads the same rule (texts ask it too).
    expect(b).toMatch(/pref_col := public\.notification_pref_column\(NEW\.type, NEW\.title\);/);
    expect(body("notification_pref_column")).toMatch(/COALESCE\(\s*m\.title_pref_columns ->> p_title,/);
  });

  it("the type map files each of the four chat titles under the messages switch", () => {
    // The newest migration that seeds the map's title routing (found by content, not pinned by name: 20261212174946
    // restated the gate after it, guardsReadTheNewestMigration).
    const dir = resolve(process.cwd(), "supabase/migrations");
    const seeds = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /SET title_pref_columns = jsonb_build_object/.test(blankSqlComments(readFileSync(resolve(dir, f), "utf8"))));
    expect(seeds.length).toBeGreaterThan(0);
    const mig = blankSqlComments(readFileSync(resolve(dir, seeds[seeds.length - 1]), "utf8"));
    const set = mig.match(/UPDATE public\.notification_type_pref_map\s+SET title_pref_columns = jsonb_build_object\(([\s\S]*?)\)\s+WHERE type = 'declutter_sales';/)?.[1] ?? "";
    const pairs = [...set.matchAll(/'([^']+)',\s*'(\w+)'/g)].map((m) => [m[1], m[2]]);
    expect(pairs.length).toBe(DECLUTTER_CHAT_TITLES.length);
    expect(Object.fromEntries(pairs)).toEqual(Object.fromEntries(DECLUTTER_CHAT_TITLES.map((t) => [t, "messages"])));
  });

  it("the email switch is New messages for a chat alert, and the type's own switch otherwise", () => {
    expect(DECLUTTER_CHAT_TITLES.length).toBe(4);
    for (const title of DECLUTTER_CHAT_TITLES) expect(declutterChatEmailPrefCol("declutter_sales", title)).toBe("email_messages");
    expect(declutterChatEmailPrefCol("declutter_sales", "Buyer paid")).toBeNull();
    expect(declutterChatEmailPrefCol("declutter_offers", "Unread message")).toBeNull();
    expect(read("supabase/functions/send-notification-email/index.ts")).toContain("const prefColumn = declutterChatEmailPrefCol(type, title) ?? mapping.prefCol");
  });

  it("Settings says so, in English and Spanish", () => {
    expect(enNotifPrefs["np.d.messages"]).toMatch(/^Job messages and Declutter chats\./);
    expect(enNotifPrefs["np.d.declutter_sales"]).toContain("Chat messages are under New messages.");
    expect(enNotifPrefs["np.d.declutter_sales"]).not.toMatch(/order messages/);
    expect(esNotifPrefs["np.d.messages"]).toMatch(/^Mensajes de trabajo y chats de Declutter\./);
    expect(esNotifPrefs["np.d.declutter_sales"]).toContain("están en Mensajes nuevos");
    expect(`${enNotifPrefs["np.d.messages"]}${esNotifPrefs["np.d.messages"]}`).not.toMatch(/—/);
  });
});

describe("FTUD-149: one softer reminder", () => {
  it("the newest sweep has no 2-hour rung and stops after the handover", () => {
    const b = body("sweep_declutter_talk_reminders");
    expect(b.length).toBeGreaterThan(1000);
    expect(b).not.toContain("interval '2 hours'");
    expect(b).toContain("o2.status = 'paid' AND o2.handed_over_at IS NULL");
    expect(b).toContain("' wrote to you about '");
    expect(b).toContain("'. Reply when you get a chance.'");
  });

  it("the reminder reads in Spanish", () => {
    expect(noticeInSpanish('Ann S. wrote to you about "Lamp". Reply when you get a chance.')).toBe('Ann S. le escribió sobre "Lamp". Responda cuando pueda.');
    expect(noticeInSpanish('Ann S. wrote to you about "Lamp" and "Chair". Reply when you get a chance.')).toBe('Ann S. le escribió sobre "Lamp" y "Chair". Responda cuando pueda.');
    expect(noticeInSpanish('The seller wrote to you about "Lamp" and 2 more items. Reply when you get a chance.')).toBe('El vendedor le escribió sobre "Lamp" y 2 artículos más. Responda cuando pueda.');
    expect(noticeInSpanish("Bo J. wrote to you about your Declutter item. Reply when you get a chance.")).toBe("Bo J. le escribió sobre su artículo de Declutter. Responda cuando pueda.");
  });
});
