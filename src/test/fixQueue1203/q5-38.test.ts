/**
 * Fix queue 1203, packet Q5-38 (Declutter notices, emails, push, Messages and badges).
 *
 * DEC-487 DEC-476 DEC-483 DEC-478 FTU-0574 DEC-477 FTU-0575 DEC-479 DEC-480 DEC-488 DEC-489
 * (DEC-609, DEC-482, DEC-490 are not built here; see the packet report.)
 * Behaviour in real Postgres: src/test/pglite/q5-38.pglite.mjs (GREEN, RED with NEW_MIGRATION=skip, four mutants).
 *
 * @mutate supabase/functions/_shared/email-templates/notificationAction.ts |   "Offer closes soon": "Answer the offer", |
 * @mutate supabase/functions/_shared/email-templates/notificationAction.ts |   if (path === "/jobs" && !/[?&]job=/.test(link ?? "")) return "See new jobs"; |
 * @mutate supabase/functions/_shared/email-templates/notificationAction.ts |     if (/[?&](order_)?talk=/.test(link ?? "")) return "Read the message"; |
 * @mutate supabase/functions/send-notification-email/index.ts | firstNameOf(profile.full_name), | profile.full_name \|\| '',
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts | /profile?tab=notifications&show=declutter | /profile?tab=notifications
 * @mutate src/components/notificationPanel/NotificationLeading.tsx |   const plainChat = isDeclutterChatOrHoldNotice(n); |   const plainChat = false;
 * @mutate src/lib/nativePush.ts |           markPushedNoticeRead(action.notification?.data?.notification_id); |
 * @mutate src/lib/i18n/enNotifPrefs.ts | A dash means we don't email that one. |
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { notificationActionLabel, actionLabelInLanguage } from "../../../supabase/functions/_shared/email-templates/notificationAction";
import { firstNameOf } from "../../../supabase/functions/_shared/firstName";
import { noticeInSpanish } from "../../lib/i18n/noticeEs";
import { isDeclutterChatOrHoldNotice } from "@/components/notificationPanel/notificationPanelHelpers";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const ROOT = process.cwd();
const src = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const MIG_DIR = resolve(ROOT, "supabase/migrations") + "/";
const MIG = readdirSync(MIG_DIR).find((f) => f.endsWith("_q5_38_declutter_notices_push_and_emails.sql"))!;
const mig = () => readFileSync(MIG_DIR + MIG, "utf8");

describe("Q5-38 emails", () => {
  it("DEC-478: offers say 'Answer the offer', chat links say 'Read the message', a sale still says 'See your sale'", () => {
    for (const title of ["New offer", "Answer the offer", "Offer closes soon"]) {
      expect(notificationActionLabel("/declutter?tab=selling&manage=1", title), title).toBe("Answer the offer");
    }
    expect(notificationActionLabel("/declutter?tab=selling", "Refund request")).toBe("Answer the request");
    expect(notificationActionLabel("/declutter?tab=selling", "Unread message")).toBe("Read the message");
    expect(notificationActionLabel("/declutter?tab=selling&order_talk=abc", "Anything")).toBe("Read the message");
    expect(notificationActionLabel("/declutter?tab=buying&talk=abc", "Anything")).toBe("Read the message");
    expect(notificationActionLabel("/declutter?tab=selling", "You sold")).toBe("See your sale");
    expect(actionLabelInLanguage("Answer the offer", "es")).toBe("Responder la oferta");
  });

  it("FTU-0574: job, roundup, applicants and payout buttons say what they open, and the closing line has no 'Tap'", () => {
    expect(notificationActionLabel("/home?job=1", "New job match")).toBe("See the job");
    expect(notificationActionLabel("/home?quickApply=1", "Apply")).toBe("See the job");
    expect(notificationActionLabel("/jobs", "More jobs near you")).toBe("See new jobs");
    expect(notificationActionLabel("/jobs", "Something")).toBe("See new jobs");
    expect(notificationActionLabel("/jobs?job=7", "Something")).toBe("See the job");
    expect(notificationActionLabel("/posts?job=7", "New application")).toBe("See who applied");
    expect(notificationActionLabel("/profile?tab=payment", "Set up payouts to get paid")).toBe("Set up payouts");
    for (const l of ["See new jobs", "See who applied", "Set up payouts"]) expect(actionLabelInLanguage(l, "es"), l).not.toBe(l);
    const tpl = src("supabase/functions/_shared/email-templates/notification.tsx");
    expect(tpl).toContain("more: 'Use the button to open it on Louisiana Helpr.'");
    expect(tpl).toContain("more: 'Use el botón para abrirlo en Louisiana Helpr.'");
    expect(tpl).not.toMatch(/Tap the button|where you can answer it/);
  });

  it("DEC-477: a Declutter email's settings link opens the Declutter group", () => {
    const idx = src("supabase/functions/send-notification-email/index.ts");
    expect(idx).toMatch(/startsWith\('declutter_'\) \? '&show=declutter' : ''/);
    expect(idx).toMatch(/jobMatchStopUrl,\s*type,\s*\)/);
    expect(src("supabase/functions/_shared/declutterSellerEmail.ts")).toContain("/profile?tab=notifications&show=declutter");
  });

  it("FTU-0575: notification, drip and win-back emails greet by first name", () => {
    expect(firstNameOf("Payton LeBlanc")).toBe("Payton");
    expect(firstNameOf("  Payton  ")).toBe("Payton");
    expect(firstNameOf(null)).toBe("");
    expect(firstNameOf("")).toBe("");
    expect(src("supabase/functions/send-notification-email/index.ts")).toContain("firstNameOf(profile.full_name)");
    const eng = src("supabase/functions/engagement-automations/index.ts");
    expect(eng.match(/greetingName: firstNameOf\(/g)?.length).toBe(3);
    expect(eng).not.toMatch(/greetingName: (person|user)\.full_name/);
  });
});

describe("Q5-38 notices and settings", () => {
  it("DEC-487: the dash is explained in words on the Shops group (it has dashes), not on Declutter (it has none)", () => {
    expect(enNotifPrefs["np.shops.body"]).toContain("A dash means we don't email that one.");
    expect(esNotifPrefs["np.shops.body"]).toContain("Una raya significa que no enviamos correo de eso.");
    expect(enNotifPrefs["np.shops.body"]).not.toMatch(/—/);
    expect(enNotifPrefs["np.dc.body"]).not.toMatch(/dash/);
    expect(esNotifPrefs["np.dc.body"]).not.toMatch(/raya/);
  });

  it("DEC-488: Declutter chat and hold notices do not wear the money tint; payments still do", () => {
    for (const title of ["New message about your order", "Unread message", "Someone's buying your item", "Reserved: check out within 30 minutes", "Reserved for you: check out in 24 hours", "Check out within 24 hours", "2 hours left to check out", "It's yours: pick a pickup time", "Free item claimed", "Checkout closed", "Buyer did not check out", "Handover done", "Enjoy your item", "Bundle accepted: waiting on payment"]) {
      expect(isDeclutterChatOrHoldNotice({ type: "declutter_sales", title }), title).toBe(true);
    }
    for (const title of ["Payment received", "Buyer paid", "Your payout for Lamp", "Card saved", "Amount owed: $4", "Setup fee coming back", "Delivery pay raised", "Your raise is coming back", "Your payout was sent", "Your payout is on its way", "You earned a share", "One-time setup fee put back", "One-time setup fee taken"]) {
      expect(isDeclutterChatOrHoldNotice({ type: "declutter_sales", title }), title).toBe(false);
    }
    expect(isDeclutterChatOrHoldNotice({ type: "declutter_refunds", title: "Refund on its way" })).toBe(false);
    expect(isDeclutterChatOrHoldNotice({ type: "payment", title: "Unread message" })).toBe(false);
    const leading = src("src/components/notificationPanel/NotificationLeading.tsx");
    expect(leading).toMatch(/const plainChat = isDeclutterChatOrHoldNotice\(n\);/);
    expect(leading).toMatch(/plainChat\s*\?\s*\{ color: "hsl\(var\(--bark\)\)" \}\s*:\s*money/);
  });

  it("DEC-476: the push carries notification_id and a tap marks the notice read", () => {
    expect(mig()).toMatch(/'thread_id', NEW\.type,[\s\S]*'notification_id', NEW\.id/);
    expect(src("supabase/functions/send-push-notification/index.ts")).toMatch(/notification_id\?: string/);
    expect(src("supabase/functions/send-push-notification/index.ts")).toMatch(/\{ notification_id: payload\.notification_id \}/);
    const np = src("src/lib/nativePush.ts");
    expect(np).toMatch(/markPushedNoticeRead\(action\.notification\?\.data\?\.notification_id\);/);
    expect(np).toMatch(/\.from\("notifications"\)\s*\.update\(\{ read: true \}\)\s*\.eq\("id", id\)/);
    // The dismiss swipe returns before it, so only a real open marks the notice read.
    expect(np.indexOf('if (actionId === "dismiss") return;')).toBeLessThan(np.indexOf("markPushedNoticeRead(action"));
  });
});

describe("Q5-38 migration", () => {
  it("DEC-479: the price-nudge title is 'Drop the price?' and the item name moves to the message (and has Spanish)", () => {
    const m = mig();
    const fn = m.slice(m.indexOf("declutter_price_nudge_sweep()"), m.indexOf("-- DEC-483"));
    expect(fn).toContain("'Drop the price?',");
    expect(fn).toContain(`format('"%s" hasn''t sold yet. Try $%s, about 15%% less. Nothing changes until you save it.', r.title, v_cents / 100)`);
    expect(fn).not.toContain("format('%s hasn''t sold yet. Drop the price?', r.title)");
    expect(noticeInSpanish("Drop the price?")).toBe("¿Bajar el precio?");
    expect(noticeInSpanish(`"Lamp" hasn't sold yet. Try $25, about 15% less. Nothing changes until you save it.`)).toBe(
      `"Lamp" todavía no se vende. Pruebe $25, un 15% menos. No cambia nada hasta que lo guarde.`,
    );
  });

  it("DEC-483: 'Card saved' opens the Buying tab", () => {
    const m = mig();
    const fn = m.slice(m.indexOf("declutter_save_card"), m.indexOf("-- DEC-476"));
    expect(fn).toContain("'/declutter?tab=buying');");
    expect(fn).not.toContain("'/declutter');");
  });

  it("DEC-480: only the seller's 'buying' notice leaves the email list; the buyer's reservations stay", () => {
    const m = mig();
    const trg = m.slice(m.indexOf("DROP TRIGGER IF EXISTS trg_email_declutter_notice"), m.indexOf("-- DEC-489"));
    expect(trg).toContain("'Someone''s buying your item',");
    expect(trg).not.toMatch(/'Reserved: check out within 30 minutes'|'Reserved for you/);
  });

  it("DEC-489: the retired still-available notices are deleted, and the PGlite proof exists", () => {
    expect(mig()).toContain("DELETE FROM public.notifications WHERE link LIKE '/declutter?tab=selling&still=%';");
    expect(src("src/test/pglite/q5-38.pglite.mjs")).toContain("DEC-489");
  });
});
