// @mutate supabase/functions/str-ical-sync/feed.ts |   if (platform === 'booking_com') return true; | 
// @mutate supabase/functions/str-ical-sync/feed.ts | else if (now.day !== k.checkout_date) out.moved.push({ known: k, uid: now.uid, day: now.day }); |
// @mutate supabase/functions/str-ical-sync/feed.ts | } else if (k.checkout_date > today) out.gone.push(k); | }
// @mutate supabase/functions/str-ical-sync/feed.ts | if (conn.last_sync_error !== EMPTY_CALENDAR_MESSAGE) return 'first'; | if (conn.last_sync_error !== EMPTY_CALENDAR_MESSAGE) return 'act';
// @mutate supabase/functions/str-ical-sync/changes.ts | if (before?.length) continue; |
// @mutate supabase/functions/str-ical-sync/index.ts | if (!isWholeCalendar(icalText)) throw new Error('not a calendar: the file is empty or cut short'); |
/*
 * PRO-11 and PRO-12 (audit 12-27). A rental host's calendar: Booking.com names every entry "CLOSED - Not available",
 * paid stays included, and Helpr skipped those, so a Booking.com host never got one cleaning; and a stay that moved or
 * was cancelled after the first read kept its old day and was still offered. The feeds below have the real shape
 * (Booking.com: bare LF line ends, no DTSTAMP, a leading space in SUMMARY, a hyphen or an en dash).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Non-literal paths, as pushCategoryAndIcalDates.test.ts does: tsconfig.app.json does not list these modules.
const FEED = "../../../supabase/functions/str-ical-sync/feed.ts";
const CHANGES = "../../../supabase/functions/str-ical-sync/changes.ts";
type Known = { id: string; event_uid: string; checkout_date: string };
const { parseIcal, compareCheckouts, isWholeCalendar, emptyRead, EMPTY_CALENDAR_MESSAGE } = (await import(/* @vite-ignore */ FEED)) as {
  EMPTY_CALENDAR_MESSAGE: string;
  emptyRead(e: unknown[], gone: number, conn: { last_sync_error: string | null; last_synced_at: string | null }, now: Date): "first" | "wait" | "act";
  parseIcal(t: string): { uid: string; summary: string; dtend: string }[];
  isWholeCalendar(t: string): boolean;
  compareCheckouts(e: unknown[], k: Known[], platform: string, today: string, last: string): {
    fresh: { uid: string; day: string }[]; moved: { known: Known; day: string }[]; renamed: { known: Known; uid: string }[]; gone: Known[];
  };
};
const { applyChanges } = (await import(/* @vite-ignore */ CHANGES)) as { applyChanges(...a: unknown[]): Promise<number> };

const TODAY = "2037-12-28", LAST = "2038-01-04";
const booking = (rows: [uid: string, start: string, end: string, dash?: string][]) =>
  ["BEGIN:VCALENDAR", "PRODID:-//admin.booking.com//NONSGML v1.0//EN", "VERSION:2.0", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...rows.flatMap(([uid, start, end, dash = "-"]) => ["BEGIN:VEVENT", `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `UID:${uid}@booking.com`, `SUMMARY: CLOSED ${dash} Not available`, "END:VEVENT"]),
    "END:VCALENDAR", ""].join("\n");
const airbnb = (rows: [uid: string, start: string, end: string, summary: string][]) =>
  ["BEGIN:VCALENDAR", "PRODID;X-RICAL-TZSOURCE=TZINFO:-//Airbnb Inc//Hosting Calendar 0.8.8//EN", "CALSCALE:GREGORIAN", "VERSION:2.0",
    ...rows.flatMap(([uid, start, end, summary]) => ["BEGIN:VEVENT", "DTSTAMP:20371227T101500Z", `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${summary}`, `UID:${uid}@airbnb.com`,
      "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/HM\r\n XXXXXXX", "END:VEVENT"]),
    "END:VCALENDAR", ""].join("\r\n");
const compare = (feed: string, known: Known[], platform: string) => compareCheckouts(parseIcal(feed), known, platform, TODAY, LAST);

describe("PRO-12: Booking.com", () => {
  it("every entry is a stay, however the dash is written", () => {
    const c = compare(booking([["aa11", "20371226", "20371230"], ["bb22", "20371230", "20380103", "–"], ["cc33", "20380201", "20380205"]]), [], "booking_com");
    expect(c.fresh.map((f) => f.day)).toEqual(["2037-12-30", "2038-01-03"]);
  });
  it("Airbnb still tells a guest from a date the host blocked", () => {
    const c = compare(airbnb([["r1", "20371226", "20371230", "Reserved"], ["b1", "20371231", "20380102", "Airbnb (Not available)"]]), [], "airbnb");
    expect(c.fresh.map((f) => f.uid)).toEqual(["r1@airbnb.com"]);
  });
  it("the same stay under a new id is not a second cleaning", () => {
    const c = compare(booking([["new1", "20371226", "20371230"]]), [{ id: "k1", event_uid: "old1@booking.com", checkout_date: "2037-12-30" }], "booking_com");
    expect([c.fresh, c.moved, c.gone]).toEqual([[], [], []]);
    expect(c.renamed).toEqual([{ known: { id: "k1", event_uid: "old1@booking.com", checkout_date: "2037-12-30" }, uid: "new1@booking.com" }]);
  });
});

describe("PRO-11: a stay that changes after the first read", () => {
  const k1 = { id: "k1", event_uid: "r1@airbnb.com", checkout_date: "2037-12-30" };
  it("moves, and one that left the calendar is gone, except on its last day", () => {
    expect(compare(airbnb([["r1", "20371226", "20380102", "Reserved"]]), [k1], "airbnb").moved).toEqual([{ known: k1, uid: "r1@airbnb.com", day: "2038-01-02" }]);
    expect(compare(airbnb([]), [k1], "airbnb").gone).toEqual([k1]);
    expect(compare(airbnb([]), [{ ...k1, checkout_date: TODAY }], "airbnb").gone).toEqual([]);
  });
  it("a file cut short is not read as cancellations", () => {
    const whole = airbnb([["r1", "20371226", "20371230", "Reserved"]]);
    expect(isWholeCalendar(whole)).toBe(true);
    expect(isWholeCalendar(whole.slice(0, -30))).toBe(false);
    expect(isWholeCalendar("<html>Sign in</html>")).toBe(false);
    expect(readFileSync(resolve(__dirname, "../../../supabase/functions/str-ical-sync/index.ts"), "utf8")).toMatch(/if \(!isWholeCalendar\(icalText\)\) throw/);
  });

  it("a calendar that comes back empty changes nothing until it is still empty an hour later", () => {
    const now = new Date("2037-12-28T15:00:00Z");
    const conn = (last_sync_error: string | null, minutesAgo: number) => ({ last_sync_error, last_synced_at: new Date(now.getTime() - minutesAgo * 60_000).toISOString() });
    const none = parseIcal(airbnb([])), some = parseIcal(airbnb([["b1", "20371231", "20380102", "Airbnb (Not available)"]]));
    expect(emptyRead(none, 1, conn(null, 240), now)).toBe("first");
    expect(emptyRead(none, 1, conn(EMPTY_CALENDAR_MESSAGE, 1), now)).toBe("wait");
    expect(emptyRead(none, 1, conn(EMPTY_CALENDAR_MESSAGE, 60), now)).toBe("act");
    expect(emptyRead(none, 0, conn(null, 240), now)).toBe("act");
    expect(emptyRead(some, 1, conn(null, 240), now)).toBe("act");
    const sync = readFileSync(resolve(__dirname, "../../../supabase/functions/str-ical-sync/index.ts"), "utf8");
    expect(sync.indexOf("if (empty !== 'act') {")).toBeGreaterThan(0);
    expect(sync.indexOf("if (empty !== 'act') {")).toBeLessThan(sync.indexOf("await applyChanges("));
  });

  // A tiny in-memory client: enough of the query builder for the writes above.
  let db: Record<string, Record<string, unknown>[]>;
  const client = {
    from(table: string) {
      let rows = db[table], op: "select" | "update" | "delete" = "select", patch: Record<string, unknown> = {};
      const q: Record<string, unknown> = {
        select: () => q, limit: () => q,
        update: (p: Record<string, unknown>) => { op = "update"; patch = p; return q; },
        delete: () => { op = "delete"; return q; },
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
        in: (c: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[c])); return q; },
        insert: (r: Record<string, unknown>) => { db[table].push({ id: `n${db[table].length + 1}`, ...r }); return Promise.resolve({ error: null }); },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => {
          const hit = [...rows];
          if (op === "update") for (const r of hit) Object.assign(r, patch);
          if (op === "delete") db[table] = db[table].filter((r) => !hit.includes(r));
          return Promise.resolve({ data: hit.map((r) => ({ id: r.id })), error: null }).then(ok);
        },
      };
      return q;
    },
  };
  const conn = { id: "c1", user_id: "host", auto_create_cleaning: true };
  const defects: string[] = [];
  const run = (feed: string, stored: Known[]) => applyChanges(client, conn, "Bayou Cottage", compare(feed, stored, "airbnb"), stored, { record: (m: string) => defects.push(m) });
  const job = (over = {}) => ({ job_id: "j1", jobs: { status: "accepted", payment_status: "escrow", date_needed: "2037-12-30", ...over } });
  beforeEach(() => { db = { str_processed_events: [{ ...k1 }], notifications: [], profiles: [{ user_id: "host", language: "en" }] }; defects.length = 0; });

  it("an unposted cleaning moves to the new day and the host is told", async () => {
    await run(airbnb([["r1", "20371226", "20380102", "Reserved"]]), [k1]);
    expect(db.str_processed_events[0].checkout_date).toBe("2038-01-02");
    expect(db.notifications).toHaveLength(1);
    expect(db.notifications[0]).toMatchObject({ title: "A checkout day changed", link: "/post-job?turnover=k1", message: "Guests now check out of Bayou Cottage on Sat, Jan 2, not Wed, Dec 30. Tap to post the cleaning job for the new day." });
  });
  it("a cleaning already booked for the old day says so louder, and opens that job", async () => {
    await run(airbnb([["r1", "20371226", "20380102", "Reserved"]]), [{ ...k1, ...job() } as Known]);
    expect(db.notifications[0]).toMatchObject({ title: "Your cleaning is booked for the wrong day", link: "/posts?job=j1", job_id: "j1" });
    expect(db.notifications[0].message).toContain("still booked for Wed, Dec 30");
  });
  it("a cancelled stay with nothing posted is no longer offered", async () => {
    await run(airbnb([]), [k1]);
    expect(db.str_processed_events).toEqual([]);
    expect(db.notifications).toEqual([]);
  });
  it("a cancelled stay with a cleaning booked is said once, in the host's language", async () => {
    db.profiles[0].language = "es";
    const stored = [{ ...k1, ...job() } as Known];
    await run(airbnb([]), stored);
    await run(airbnb([]), stored);
    expect(db.notifications.map((n) => n.title)).toEqual(["Un huésped canceló, pero su limpieza sigue en pie"]);
    expect(db.str_processed_events).toHaveLength(1);
    expect(defects).toEqual([]);
  });
});
