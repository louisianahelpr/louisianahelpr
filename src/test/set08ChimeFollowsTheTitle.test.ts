/**
 * SET-08 review (2026-12-28): the website's chime chose a notice's switch by its type alone, so it rang for "started
 * work" with Helpr's progress off, though the push stayed quiet. It reads the type map in the push's order now
 * (public.notification_pref_column): the whole title, the longest title pattern, then the type's own switch.
 *
 * @mutate src/components/notificationPanel/arrivalCategory.ts |   const column = columnFor(n, l); |   const column = l.typeColumns.get(n.type);
 * @mutate src/components/notificationPanel/arrivalCategory.ts | .select("type, pref_column, title_pref_columns") | .select("type, pref_column")
 * @mutate src/components/notificationPanel/arrivalCategory.ts | b.length - a.length | a.length - b.length
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Notification } from "@/components/notificationPanel/types";

const MAP = [{ type: "info", pref_column: "system_alerts", title_pref_columns: { "Dispute decided": "job_updates", "% started work": "work_status", "%work": "reviews" } }, { type: "review", pref_column: "reviews", title_pref_columns: null }];
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // Like PostgREST: only the columns asked for come back.
    from: (table: string) => ({ select: async (cols: string) => ({ error: null, data: table === "job_reminder_types" ? [] : MAP.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => cols.split(", ").includes(k)))) }) }),
  },
}));
const { categoryAllows, loadArrivalLookups, resetArrivalCategory } = await import("@/components/notificationPanel/arrivalCategory");

const on = { system_alerts: true, job_updates: true, work_status: true, reviews: true };
const rings = async (type: string, title: string, off: keyof typeof on) => {
  const l = await loadArrivalLookups();
  if (!l) throw new Error("no lookups");
  return categoryAllows({ type, title, message: "x" } as Notification, { ...on, [off]: false }, l);
};
beforeEach(resetArrivalCategory);

describe("the chime follows the same switch as the push", () => {
  it("a whole title, then the longest pattern, then the type", async () => {
    expect(await rings("info", "Dispute decided", "job_updates")).toBe(false);
    expect(await rings("info", "Dispute decided", "system_alerts")).toBe(true);
    expect(await rings("info", "Sam started work", "work_status")).toBe(false);
    expect(await rings("info", "Sam started work", "reviews")).toBe(true);
    expect(await rings("info", "A plain note", "system_alerts")).toBe(false);
    expect(await rings("review", "Sam started work", "reviews")).toBe(false);
  });
});
