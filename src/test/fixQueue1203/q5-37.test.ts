/**
 * Fix queue 1203, packet Q5-37: notification settings copy and placement (DEC-450, DEC-484, V-365, V-366, V-367, V-368).
 *
 * @mutate src/components/notificationPreferences/constants.tsx | and when someone near you wants an item like one you're selling. | and saved Declutter searches.
 * @mutate src/components/notificationPreferences/constants.tsx | Job messages and Declutter chats. | Job messages.
 * @mutate src/components/NotificationPreferences.tsx | {t("np.dashLegend")} | {""}
 * @mutate src/components/notificationPreferences/QuietHoursCard.tsx | {!quietEnabled && <> {t("np.quiet.offHint")}</>} | {""}
 * @mutate src/lib/i18n/enNotifPrefs.ts | Tells you when to leave, based on your drive time | When it's time to leave: your drive time
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { declutterRows, rows } from "@/components/notificationPreferences/constants";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const src = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const en = enNotifPrefs as Record<string, string>;
const es = esNotifPrefs as Record<string, string>;

describe("Q5-37 notification settings", () => {
  it("DEC-450: Wanted and saved searches says it also controls the seller's alert", () => {
    const row = declutterRows.find((r) => r.key === "declutter_wanted");
    expect(row?.description).toBe("Matches for your Wanted posts and saved searches, and when someone near you wants an item like one you're selling.");
    expect(en["np.d.declutter_wanted"]).toBe(row?.description);
    expect(es["np.d.declutter_wanted"]).toMatch(/cerca de usted/);
  });

  // FTUD-147 (12-11) moved Declutter chats under New messages (push and email follow that switch, 20261212015807).
  it("DEC-484 / FTUD-147: the Messages row says it covers Declutter chats", () => {
    const d = rows.find((r) => r.key === "messages")?.description ?? "";
    expect(d).toContain("Job messages and Declutter chats.");
    expect(d).not.toMatch(/job message is still unread/);
    expect(en["np.d.messages"]).toBe(d);
    expect(es["np.d.messages"]).toContain("chats de Declutter");
  });

  it("V-366: plain wording for the message, leave-now and 8 AM reminders, no run-ons", () => {
    expect(en["np.jr.d.head_out"]).toBe("Tells you when to leave, based on your drive time (or 30 minutes before if we can't tell). Not sent once you tap On my way.");
    expect(en["np.jr.d.morning_of"]).toBe("At 8 AM on the day of a job that starts at 10 AM or later.");
    expect(en["np.d.messages"]).toContain("after 15 minutes and again after 2 hours");
    expect(es["np.jr.d.morning_of"]).not.toMatch(/Se omite/);
    expect(es["np.jr.d.head_out"]).toMatch(/^Le avisa/);
  });

  it("V-365: a legend says what the dash means, in both languages", () => {
    expect(en["np.dashLegend"]).toBe("A dash (—) means that alert isn't sent that way.");
    expect(es["np.dashLegend"]).toMatch(/Una raya/);
    expect(src("src/components/NotificationPreferences.tsx")).toContain('t("np.dashLegend")');
  });

  it("V-367: Quiet hours shows the default hours while it is off", () => {
    expect(en["np.quiet.offHint"]).toBe("Turn it on to pick the hours. It starts at 10 PM to 7 AM.");
    expect(es["np.quiet.offHint"]).toBeTruthy();
    expect(src("src/components/notificationPreferences/QuietHoursCard.tsx")).toMatch(/!quietEnabled && <> \{t\("np\.quiet\.offHint"\)\}<\/>/);
  });

  it("V-368: Send a test sits above the switch list and the safety note sits right under All notifications", () => {
    const s = src("src/components/NotificationPreferences.tsx");
    const test = s.indexOf("<TestSendCard");
    const all = s.indexOf('t("np.all")');
    const safety = s.indexOf('t("np.footer.safety")');
    const group = s.indexOf("<DeclutterNotificationGroup");
    expect(test).toBeGreaterThan(-1);
    expect(test).toBeLessThan(all);
    expect(safety).toBeGreaterThan(all);
    expect(safety).toBeLessThan(group);
    expect(s.slice(safety - 400, safety + 100)).not.toContain("text-ds-11");
  });
});
