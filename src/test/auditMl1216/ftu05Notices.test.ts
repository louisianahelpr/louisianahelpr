/**
 * Audit ml-1216 lane ftu-05: notice and email words.
 * FTU-0545: the no-show warning says what it means (the next rung) as well as how to dispute it, in the app template
 * and in the server-written row, word for word (suppress_exact_duplicate_notification matches on the text).
 * @mutate supabase/functions/_shared/greetingFirstName.ts | .split(/\s+/)[0] ?? "" |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NOTIFICATION_TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const root = resolve(__dirname, "../../..");

describe("FTU-0545 no-show warning says what it means", () => {
  it("template and newest report_helper_no_show say the same thing", () => {
    const t = NOTIFICATION_TEMPLATES.no_show_reported.build({
      job: { id: "j1", title: "Mow two lawns" }, senderRole: "poster", noShowAction: "warning", now: new Date(),
    } as never);
    expect(t?.message).toBe(
      'You received a no-show warning for "Mow two lawns". A second no-show restricts your account for 7 days. If this is wrong, tell us from Warnings and strikes.',
    );
    const def = effectiveDefs(resolve(root, "supabase/migrations")).get("report_helper_no_show");
    const sql = readFileSync(resolve(root, "supabase/migrations", def!.file), "utf8");
    expect(sql).toContain("\". A second no-show restricts your account for 7 days. If this is wrong, tell us from Warnings and strikes.' END,");
  });
});

describe("FTU-0575 notification, drip and win-back emails greet by first name", () => {
  it("first word only", async () => {
    const { greetingFirstName } = await import("../../../supabase/functions/_shared/greetingFirstName");
    expect(greetingFirstName("Payton LeBlanc")).toBe("Payton");
    expect(greetingFirstName("  Payton   Marie LeBlanc ")).toBe("Payton");
    expect(greetingFirstName(null)).toBe("");
  });
  it("the senders pass it, never the full name", () => {
    const notify = readFileSync(resolve(root, "supabase/functions/send-notification-email/index.ts"), "utf8");
    expect(notify).toContain("greetingFirstName(profile.full_name)");
    expect(notify).not.toMatch(/safeLink,\s*profile\.full_name \|\| ''/);
    const auto = readFileSync(resolve(root, "supabase/functions/engagement-automations/index.ts"), "utf8");
    expect(auto).not.toMatch(/greetingName: (person|user)\.full_name/);
    expect(auto.match(/greetingName: greetingFirstName\(/g)?.length).toBe(3);
  });
});

describe("FTU-0574 notice email buttons name where they go", () => {
  it("Home job links, the roundup, a new application and payout setup", async () => {
    const { notificationActionLabel, actionLabelInLanguage } = await import("../../../supabase/functions/_shared/email-templates/notificationAction");
    expect(notificationActionLabel("/home?job=j1")).toBe("See the job");
    expect(notificationActionLabel("/home?quickApply=j1")).toBe("See the job");
    expect(notificationActionLabel("/home")).toBe("Open Louisiana Helpr");
    expect(notificationActionLabel("/jobs", "More jobs near you")).toBe("See new jobs");
    expect(notificationActionLabel("/jobs/j1", "New application")).toBe("See who applied");
    expect(notificationActionLabel("/profile?tab=payment")).toBe("Add your bank");
    for (const l of ["See new jobs", "See who applied", "Add your bank"]) expect(actionLabelInLanguage(l, "es")).not.toBe(l);
  });
  it("the closing line fits an informational notice and a desktop reader", () => {
    const tpl = readFileSync(resolve(root, "supabase/functions/_shared/email-templates/notification.tsx"), "utf8");
    expect(tpl).toContain("more: 'Use the button to open it on Louisiana Helpr.',");
    expect(tpl).toContain("more: 'Use el botón para abrirlo en Louisiana Helpr.',");
    expect(tpl).not.toContain("where you can answer it or take the next step");
  });
});

describe("FTU-0570 gift price alert emails carry the affiliate disclosure", () => {
  it("both emails end with the guides' disclosure", async () => {
    const { PRICE_ALERT_COPY } = await import("../../../supabase/functions/_shared/giftPriceAlerts");
    expect(PRICE_ALERT_COPY.disclosure).toBe(
      "Affiliate links: Louisiana Helpr may earn a commission when you buy from a store linked here, at no extra cost to you.",
    );
    const tpl = readFileSync(resolve(root, "supabase/functions/_shared/email-templates/giftPriceAlert.tsx"), "utf8");
    expect(tpl.match(/\{C\.disclosure\}<\/Text>\s*<\/BaseLayout>/g)?.length).toBe(2);
  });
});

describe("FTU-0578 Spanish notices", () => {
  it("a job match and the still-on button read naturally", async () => {
    const { noticeInSpanish } = await import("../../../supabase/functions/_shared/noticeEs");
    const { actionLabelInLanguage } = await import("../../../supabase/functions/_shared/email-templates/notificationAction");
    expect(noticeInSpanish("Match for you")).toBe("Un trabajo para usted");
    expect(noticeInSpanish("🌿 Match for you")).toBe("🌿 Un trabajo para usted");
    expect(actionLabelInLanguage("Confirm I'm still on", "es")).toBe("Confirmar que sí voy");
  });
  it("the confirm-your-email reminder has Spanish, chosen by the sign-up's language", async () => {
    const m = await import("../../../supabase/functions/_shared/confirmReminder");
    expect(m.confirmReminderLang({ lang: "es" })).toBe("es");
    expect(m.confirmReminderLang({})).toBe("en");
    expect(m.confirmReminderLang(null)).toBe("en");
    expect(m.confirmReminderCopy(2, "es").subject).toBe("Su cuenta de Louisiana Helpr le está esperando");
    expect(m.confirmReminderCopy(2, "en")).toBe(m.CONFIRM_REMINDER_COPY[2]);
    expect(m.CONFIRM_REMINDER_COPY_ES[2].after).toMatch(/único recordatorio/);
    const fn = readFileSync(resolve(root, "supabase/functions/confirm-reminders/index.ts"), "utf8");
    expect(fn).toContain("subject: confirmReminderCopy(step, lang).subject,");
    expect(fn).toContain("React.createElement(ConfirmReminderEmail, { step, confirmationUrl, lang })");
  });
});
