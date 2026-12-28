/**
 * F260q (owner 11-11, OWNER-DECISIONS.md "Spanish everything"): the notifications panel's own words (header, Mark all
 * read, the Unread | All filter, the Messages row, the empty state, the footer lines) read the member's language from
 * the dictionary (enNotifications.ts / esNotifications.ts). Source-level: no English literal of them is left in the
 * panel, each key is drawn, and each Spanish word differs from the English. The notices themselves come from the
 * server in English (phase 2).
 *
 * @mutate src/components/NotificationPanelView.tsx |           title={t("notif.title")} |           title="Notifications"
 * @mutate src/components/NotificationPanelView.tsx | <BellRing className="w-4 h-4" /> {pushBlocked ? t("notif.pushOffRow") : turnOnWords} | <BellRing className="w-4 h-4" /> Turn on push notifications
 * @mutate src/components/NotificationPanelView.tsx |         { key: "unread", label: t("notif.unread"), count: unreadCount }, |         { key: "unread", label: "Unread", count: unreadCount },
 * @mutate src/components/NotificationPanelView.tsx |   const turnOnWords = isWebDesktop ? t("notif.turnOnPushHere") : t("notif.turnOnPush"); |   const turnOnWords = "Turn on push notifications";
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { enNotifications } from "@/lib/i18n/enNotifications";
import { esNotifications } from "@/lib/i18n/esNotifications";

// The row's More | Less toggle lives in NotificationMessage.tsx; read as part of the panel.
const view = blankComments(readFileSync("src/components/NotificationPanelView.tsx", "utf8")) +
  blankComments(readFileSync("src/components/notificationPanel/NotificationMessage.tsx", "utf8")) +
  // The foreground push toast's own words (New notification, View) are panel words too (F260q).
  blankComments(readFileSync("src/lib/nativePush.ts", "utf8")) +
  // Audit 12-1 #47: the "N more on this job" fold under a row is a panel word too.
  blankComments(readFileSync("src/components/notificationPanel/JobFoldToggle.tsx", "utf8")) +
  // Fix queue Q3-16: the list's states (NotificationListStates) and the day's "{n} new jobs posted" row (foldByJob).
  blankComments(readFileSync("src/components/notificationPanel/NotificationListStates.tsx", "utf8")) +
  blankComments(readFileSync("src/components/notificationPanel/notificationPanelHelpers.tsx", "utf8")) +
  // Fix queue Q3-16 FTU-0502: the bell's toasts (NotificationPanel) and its name (NotificationTrigger).
  blankComments(readFileSync("src/components/NotificationPanel.tsx", "utf8")) +
  blankComments(readFileSync("src/components/notificationPanel/NotificationTrigger.tsx", "utf8"));

describe("F260q: the notifications panel speaks the member's language", () => {
  const keys = Object.keys(enNotifications) as (keyof typeof enNotifications)[];

  it("draws every panel word through t()", () => {
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) expect(view, k).toContain(`t("${k}"`);
    expect(view).toContain('import { useLanguage } from "@/lib/i18n/language";');
  });

  it("leaves no English literal of those words in the panel", () => {
    for (const k of keys) {
      const english = enNotifications[k].split("{")[0].trim();
      if (english.length < 4) continue;
      expect(view.includes(`"${english}`) || view.includes(`>${english}`) || view.includes(` ${english}\n`), `${k}: ${english}`).toBe(false);
    }
  });

  it("each Spanish word is Spanish (differs from the English)", () => {
    for (const k of keys) expect(esNotifications[k], k).not.toBe(enNotifications[k]);
    expect(esNotifications["notif.title"]).toBe("Notificaciones");
  });
});
