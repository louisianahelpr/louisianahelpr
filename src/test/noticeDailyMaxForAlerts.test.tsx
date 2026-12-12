/**
 * GUARD (Vinted vs Declutter 12-11 #16, owner 12-12 "Build all 17"): a "most per day" choice (1, 2, 5, 10, 20 or all)
 * for saved-search alerts and price-drop alerts. Migration 20261212055843; backend proof
 * src/test/pglite/noticeDailyMaxForAlerts.pglite.mjs (cap, bell row kept, Wanted replies never capped, CHECK, grants).
 *
 * Built from the migrations (the NEWEST fan_out_push_on_notification) and the Notifications screen:
 *   1. The push fan-out skips the push past the member's number for the Louisiana day, for price drops and for the
 *      saved-search title only, and never drops the bell row (it RETURNs NEW). Which notices are capped is the type
 *      map's daily_max_columns ('*' = every title of the type), never a type named in the gate.
 *   2. Both columns are CHECKed to 1, 2, 5, 10, 20 (NULL = all) and sit in the deploy-lag list.
 *   3. The screen offers All, 1, 2, 5, 10, 20 for each and writes null for All; EN and ES words.
 *
 * @mutate supabase/migrations/20261212072719_declutter_chat_push_switch_in_type_map.sql |     IF v_sent_today >= v_daily_max THEN |     IF v_sent_today > v_daily_max THEN
 * @mutate supabase/migrations/20261212055843_notice_daily_max_for_alerts.sql | jsonb_build_object('New item matches your saved search', 'saved_search_daily_max') | jsonb_build_object('*', 'saved_search_daily_max')
 * @mutate supabase/migrations/20261212072719_declutter_chat_push_switch_in_type_map.sql |        AND (v_daily_any_title OR n.title = NEW.title) |        AND true
 * @mutate src/components/notificationPreferences/DailyMaxChoices.tsx | e.target.value === "all" ? null : Number(e.target.value) | Number(e.target.value)
 * @mutate src/components/notificationPreferences/deployLagColumns.ts |   ...DAILY_MAX_COLUMNS,\n] as const; | ] as const;
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { DailyMaxChoices, DAILY_MAX_CHOICES } from "@/components/notificationPreferences/DailyMaxChoices";
import { ALL_PRESENT, columnsPresentIn, dailyMaxColumnsPresent, stripMissingColumns } from "@/components/notificationPreferences/deployLagColumns";
import { defaultPrefs } from "@/components/notificationPreferences/constants";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const ROOT = resolve(__dirname, "../..");
const MIGRATIONS = resolve(ROOT, "supabase/migrations");
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");

describe("#16 most alerts a day: the server", () => {
  const body = flat(effectiveDefs(MIGRATIONS).get("fan_out_push_on_notification")?.stmt ?? "");

  it("the newest fan-out reads each cap for its own kind and skips only the push past it, for the Louisiana day", () => {
    expect(body.length).toBeGreaterThan(1000);
    expect(body).toContain("SELECT COALESCE(m.daily_max_columns ->> NEW.title, m.daily_max_columns ->> '*'), (m.daily_max_columns ->> NEW.title) IS NULL INTO v_daily_col, v_daily_any_title FROM public.notification_type_pref_map m WHERE m.type = NEW.type;");
    expect(body).toContain("EXECUTE format('SELECT ($1).%I', v_daily_col) INTO v_daily_max USING prefs;");
    expect(body).toContain("AND (v_daily_any_title OR n.title = NEW.title)");
    expect(body).toContain("AND n.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago');");
    expect(body).toContain("IF v_sent_today >= v_daily_max THEN RETURN NEW; END IF;");
    // The cap sits after the category switches and before the push is sent.
    expect(body.indexOf("v_sent_today >= v_daily_max")).toBeLessThan(body.indexOf("net.http_post"));
  });

  it("both columns accept only 1, 2, 5, 10, 20 or NULL", () => {
    const sql = flat(readFileSync(resolve(MIGRATIONS, "20261212055843_notice_daily_max_for_alerts.sql"), "utf8"));
    expect(sql).toContain("CHECK (saved_search_daily_max IS NULL OR saved_search_daily_max IN (1, 2, 5, 10, 20))");
    expect(sql).toContain("CHECK (price_drop_daily_max IS NULL OR price_drop_daily_max IN (1, 2, 5, 10, 20))");
    // The map files every price drop, and only the saved-search title of declutter_wanted, under its cap.
    expect(sql).toContain("SET daily_max_columns = jsonb_build_object('*', 'price_drop_daily_max') WHERE type = 'declutter_price_drops';");
    expect(sql).toContain("SET daily_max_columns = jsonb_build_object('New item matches your saved search', 'saved_search_daily_max') WHERE type = 'declutter_wanted';");
    expect([...DAILY_MAX_CHOICES]).toEqual([1, 2, 5, 10, 20]);
  });
});

describe("#16 most alerts a day: the Notifications screen", () => {
  it("no cap by default, and the columns are dropped from writes until deployed", () => {
    expect(defaultPrefs.saved_search_daily_max).toBeNull();
    expect(defaultPrefs.price_drop_daily_max).toBeNull();
    expect(dailyMaxColumnsPresent(ALL_PRESENT)).toBe(true);
    const lag = columnsPresentIn({ declutter_wanted: true });
    expect(dailyMaxColumnsPresent(lag)).toBe(false);
    const payload: Record<string, unknown> = { saved_search_daily_max: 5, price_drop_daily_max: null };
    stripMissingColumns(payload, lag);
    expect(payload).toEqual({});
  });

  it("each choice offers All, 1, 2, 5, 10, 20; picking writes the number, All writes null", () => {
    const patch = vi.fn(async () => undefined);
    render(<DailyMaxChoices prefs={{ ...defaultPrefs, price_drop_daily_max: 2 }} patchPrefs={patch} disabled={false} />);
    const saved = screen.getByRole("combobox", { name: "Most saved-search alerts a day" }) as HTMLSelectElement;
    const drops = screen.getByRole("combobox", { name: "Most price-drop alerts a day" }) as HTMLSelectElement;
    expect([...saved.options].map((o) => o.textContent)).toEqual(["All", "1", "2", "5", "10", "20"]);
    expect(saved.value).toBe("all");
    expect(drops.value).toBe("2");
    fireEvent.change(saved, { target: { value: "5" } });
    fireEvent.change(drops, { target: { value: "all" } });
    expect(patch.mock.calls).toEqual([[{ saved_search_daily_max: 5 }, "saved_search_daily_max"], [{ price_drop_daily_max: null }, "price_drop_daily_max"]]);
    expect(screen.getByText(/You still see every one in your Inbox/)).toBeTruthy();
  });

  it("English and Spanish words", () => {
    for (const k of ["np.max.savedSearch", "np.max.priceDrop", "np.max.all", "np.max.note"] as const) {
      expect(enNotifPrefs[k]).toBeTruthy();
      expect(esNotifPrefs[k as keyof typeof esNotifPrefs]).toBeTruthy();
    }
  });
});
