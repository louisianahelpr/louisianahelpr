/**
 * Unit tests for the `saved-helper-availability-push` Supabase edge function.
 *
 * THE DEFECT THIS PINS
 *
 * The cron's "already told them" cursor lives on `profiles.saved_helper_seen`
 * and is written with `.update(...).eq("user_id", id)`. A customer with no
 * `profiles` row makes that UPDATE match ZERO rows, and PostgREST answers
 * `{ data: null, error: null }` — so the old code's `if (updateErr)` never
 * fired, nothing was logged, and the cursor stayed empty. Every subsequent run
 * therefore re-sent the identical notification: verified in prod 2026-09-11,
 * 20 byte-identical "Lexi updated availability" rows for one customer, one per
 * 6-hourly tick since 2026-09-07, still growing. `favorite_helpers` has no FK
 * to `profiles`, so the orphan that triggers it is reachable with no other bug.
 *
 * Runs the REAL function source through the edge harness.
 *
 * ALSO PINS the B4 opt-in gate (owner live-QA 2026-09-15): these nudges are
 * OFF by default; only a customer whose
 * `notification_preferences.saved_helper_availability` is true is notified.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const CRON_SECRET = "cron-secret";
const HELPER = "helper-1";

async function loadConfigured(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    CRON_SECRET,
  });
  return loadEdgeFunction("saved-helper-availability-push");
}

function cronRequest(fn: EdgeHarness) {
  return fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
}

/**
 * One saved-helper pair whose helper has fresh availability.
 * `customerHasProfile: false` reproduces the prod orphan.
 * `optedIn` decides whether the customer's row comes back from the
 * `notification_preferences` opt-in read (which the real query filters to
 * `saved_helper_availability = true` — the mock ignores filters, so the
 * scenario stands in for the filtered result).
 */
const SATURDAY = { helper_id: HELPER, updated_at: "2026-09-10T00:00:00Z", is_available: true, day_of_week: 6, start_time: "09:00:00", end_time: "17:00:00", specific_date: null };

function seed(customerId: string, customerHasProfile: boolean, optedIn = true, seen: Record<string, string> = {}, slots: Array<Record<string, unknown>> = [SATURDAY]) {
  scenario.reads.favorite_helpers = { rows: [{ customer_id: customerId, helper_id: HELPER }] };
  scenario.reads.helper_availability = { rows: slots };
  scenario.reads.profiles = {
    // The helper-name read (`user_id, full_name`) falls through to `rows`.
    rows: [{ user_id: HELPER, full_name: "Lexi Lombas" }],
    selectOverrides: [
      {
        // The cursor read (`user_id, saved_helper_seen, full_name`).
        includes: "saved_helper_seen",
        result: {
          rows: customerHasProfile
            ? [{ user_id: customerId, saved_helper_seen: seen, full_name: "Pat P." }]
            : [],
        },
      },
    ],
  };
  scenario.reads.notification_preferences = {
    rows: optedIn ? [{ user_id: customerId }] : [],
  };
}

const notificationInserts = () =>
  scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert");

describe("saved-helper-availability-push", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });

  it("notifies a customer whose cursor can actually be stored", async () => {
    seed("customer-1", true);
    const fn = await loadConfigured();
    const res = await cronRequest(fn);
    expect(res.status).toBe(200);

    const inserts = notificationInserts();
    expect(inserts).toHaveLength(1);
    expect((inserts[0].payload as Array<Record<string, unknown>>)).toHaveLength(1);

    // And the cursor bump is asserted on ROWS, not on a null error.
    const bump = scenario.writes.find((w) => w.table === "profiles" && w.op === "update");
    expect(bump).toBeDefined();
    expect(bump?.selectCols).toBe("user_id");
  });

  it("does NOT notify a customer with no profiles row — the cursor could never advance", async () => {
    seed("orphan-customer", false);
    const fn = await loadConfigured();
    const res = await cronRequest(fn);

    expect(notificationInserts()).toHaveLength(0);
    // Skipped, not swallowed: the run reports the defect.
    expect(res.status).not.toBe(200);
    const body = JSON.parse(await res.text());
    expect(JSON.stringify(body)).toContain("orphan-customer");
  });

  // B4: the opt-in gate. A customer with a real profile and fresh saved-helper
  // availability, who has NOT enabled the preference (the default), gets
  // nothing — no in-app notification and no push. This is a clean no-send, not
  // a defect, so the run still reports success.
  it("does NOT notify a customer who has not opted in (default OFF)", async () => {
    seed("customer-opted-out", true, false);
    const fn = await loadConfigured();
    const res = await cronRequest(fn);

    expect(res.status).toBe(200);
    expect(notificationInserts()).toHaveLength(0);
  });

  /**
   * THE OPT-IN GATE HAS TO LIVE IN THE QUERY, and nothing above proves it does.
   *
   * The supabase double RECORDS chained filters but never MATCHES on them: the
   * `notification_preferences` read resolves to whatever `seed()` put in
   * `scenario.reads`, opt-in clause or no opt-in clause. Measured 2026-09-21 by
   * deleting `.eq("saved_helper_availability", true)` from the function: all
   * three tests above stayed green, while the shipped behaviour would have
   * become "nudge every customer who has ANY notification_preferences row" —
   * the exact default-OFF promise the owner made on 2026-09-15, undefended.
   *
   * `readQueries` records the clause real PostgREST would have applied, so the
   * gate is asserted on the QUERY: present, on the right column, equal to true.
   */
  it("reads the opt-in list SCOPED to saved_helper_availability = true", async () => {
    seed("customer-1", true);
    const fn = await loadConfigured();
    await cronRequest(fn);

    const prefReads = scenario.readQueries.filter((q) => q.table === "notification_preferences");
    // Guard against a vacuous pass: the read must have happened at all.
    expect(prefReads.length).toBeGreaterThan(0);
    const gate = prefReads[0].filters.find((f) => f.column === "saved_helper_availability");
    expect(gate, "the opt-in gate must be in the query, not in the test's scenario").toBeDefined();
    expect(gate!.op).toBe("eq");
    expect(gate!.value).toBe(true);
    // …and the read is still scoped to the customers this run is about.
    expect(prefReads[0].filters.map((f) => f.column)).toContain("user_id");
  });

  // FTU-0661 (audit 1216): Save re-inserts the whole week, so fresh timestamps are not news. The cursor is a
  // fingerprint of the open slots; only a day turning on or hours widening sends a nudge (in JOB-182's words, which have a Spanish shape).
  it("FTU-0661: a day that opened sends the nudge", async () => {
    seed("customer-1", true);
    const fn = await loadConfigured();
    await cronRequest(fn);
    const rows = notificationInserts()[0].payload as Array<Record<string, unknown>>;
    expect(rows[0].title).toBe("Lexi updated availability");
    expect(rows[0].message).toBe("Lexi has new openings. Tap to offer them a job.");
  });

  it("FTU-0661: an unchanged Save (fresh timestamps, same slots) sends nothing", async () => {
    seed("customer-1", true, true, { [HELPER]: "v2:6@09:00-17:00" }, [{ ...SATURDAY, updated_at: "2026-12-16T00:00:00Z" }]);
    const fn = await loadConfigured();
    const res = await cronRequest(fn);
    expect(res.status).toBe(200);
    expect(notificationInserts()).toHaveLength(0);
  });

  it("FTU-0661: an old timestamp cursor is replaced quietly, no burst at the switch-over", async () => {
    seed("customer-1", true, true, { [HELPER]: "2026-09-10T00:00:00Z" });
    const fn = await loadConfigured();
    await cronRequest(fn);
    expect(notificationInserts()).toHaveLength(0);
    const bump = scenario.writes.find((w) => w.table === "profiles" && w.op === "update");
    expect((bump?.payload as { saved_helper_seen: Record<string, string> }).saved_helper_seen[HELPER]).toBe("v2:6@09:00-17:00");
  });

  it("FTU-0661: wider hours on a day already open send the nudge", async () => {
    seed("customer-1", true, true, { [HELPER]: "v2:6@10:00-14:00" });
    const fn = await loadConfigured();
    await cronRequest(fn);
    const rows = notificationInserts()[0].payload as Array<Record<string, unknown>>;
    expect(rows[0].message).toBe("Lexi has new openings. Tap to offer them a job.");
  });
});

// @mutate supabase/functions/saved-helper-availability-push/index.ts | .eq("saved_helper_availability", true) |

describe("FTU-0661: openings fingerprint", () => {
  it("reads weekly slots only, several days in order", async () => {
    const { availabilityFingerprint, openingsChange } = await import("../../../supabase/functions/saved-helper-availability-push/openings");
    const fp = availabilityFingerprint([
      { day_of_week: 0, start_time: "10:00:00", end_time: "14:00:00", is_available: true },
      { day_of_week: 6, start_time: "09:00:00", end_time: "17:00:00", is_available: true },
      { day_of_week: null, specific_date: "2026-12-25", is_available: true },
    ]);
    expect(fp).toBe("v2:0@10:00-14:00,6@09:00-17:00");
    const change = openingsChange("v2:", fp);
    expect(change).toEqual({ kind: "opened", newDays: [0, 6], widerDays: [] });
    // A day turned off is not news.
    expect(openingsChange(fp, "v2:6@09:00-17:00")).toEqual({ kind: "none" });
    // JOB-251: marking one date off, or taking it back, leaves the fingerprint as it was.
    const week = [{ day_of_week: 6, start_time: "09:00:00", end_time: "17:00:00", is_available: true }];
    expect(availabilityFingerprint([...week, { day_of_week: 6, specific_date: "2026-12-26", is_available: false, start_time: null, end_time: null }]))
      .toBe(availabilityFingerprint(week));
  });
});
