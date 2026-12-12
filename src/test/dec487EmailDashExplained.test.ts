/**
 * DEC-487: a row with no email (a dash in the Email column) explained the dash only with a hover title, which a phone
 * never shows. The group's visible intro now says what the dash means, in both languages, for every group (Declutter,
 * Shops) that has a dash. Built from the rows themselves, so a new dashed row in a group without the line goes red.
 *
 * @mutate src/lib/i18n/enNotifPrefs.ts | from shops. A dash means we don't email that one. Everything | from shops. Everything
 * @mutate src/lib/i18n/esNotifPrefs.ts | tiendas. Una raya significa que no enviamos correo de eso. Todo | tiendas. Todo
 */
import { describe, expect, it } from "vitest";
import { declutterRows, shopsRows } from "@/components/notificationPreferences/constants";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const GROUPS = [
  { name: "Declutter", rows: declutterRows, intro: "np.dc.body" },
  { name: "Shops", rows: shopsRows, intro: "np.shops.body" },
] as const;

describe("DEC-487: a group with an email dash says what the dash means", () => {
  it("is not vacuous", () => {
    const dashed = GROUPS.flatMap((g) => g.rows.filter((r) => r.noEmailSwitch));
    expect(dashed.length).toBeGreaterThan(2);
  });

  it.each(GROUPS)("$name intro explains the dash when a row shows one", ({ rows, intro }) => {
    if (!rows.some((r) => r.noEmailSwitch)) return;
    expect((enNotifPrefs as Record<string, string>)[intro]).toMatch(/A dash means we don't email that one\./);
    expect((esNotifPrefs as Record<string, string>)[intro]).toMatch(/Una raya significa que no enviamos correo de eso\./);
  });
});
