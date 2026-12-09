/**
 * Fix queue 1203, packet Q3-16 (edge half): cleanup-notifications.
 *
 * FTU-0486 (first-time user audit 12-03): the sweep deleted only READ notices older than 30 days, so unread "New job
 * posted" and giveaway reminder notices stayed forever and kept the Inbox badge high. It now also deletes those two
 * broadcast kinds after 14 days, read or not, and still keeps every other notice to the read-only rule.
 *
 * Red before: on 99b5bb131a (origin/train/ftux-1203) this file fails "deletes broadcast kinds after 14 days" (one
 * delete, scoped to read = true, nothing by type).
 *
 * @mutate supabase/functions/cleanup-notifications/index.ts |       .in("type", BROADCAST_TYPES) |       .eq("read", true)
 * @mutate supabase/functions/cleanup-notifications/index.ts | const BROADCAST_DAYS = 14; | const BROADCAST_DAYS = 30;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const CRON_SECRET = "cron-secret";

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
});

const DAY = 24 * 60 * 60 * 1000;

describe("Q3-16 cleanup-notifications", () => {
  it("FTU-0486: deletes job_match and giveaway reminder notices after 14 days, read or not; others only once read", async () => {
    scenario.reads.notifications = { rows: [{ id: "n1" }] };
    const fn = await loadEdgeFunction("cleanup-notifications");
    const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
    expect(res.status).toBe(200);

    const deletes = scenario.writes.filter((w) => w.table === "notifications" && w.op === "delete");
    expect(deletes.length).toBe(2);

    // The old rule is untouched: read rows, 30 days.
    const readSweep = deletes.find((d) => d.filters.some((f) => f.op === "eq" && f.column === "read" && f.value === true));
    expect(readSweep).toBeTruthy();

    // The new rule: the two broadcast kinds, 14 days, no read filter.
    const broadcast = deletes.find((d) => d.filters.some((f) => f.op === "in" && f.column === "type"));
    expect(broadcast, "a delete scoped by type").toBeTruthy();
    const types = broadcast!.filters.find((f) => f.op === "in" && f.column === "type")!.value;
    expect([...(types as string[])].sort()).toEqual(["giveaway_reminders", "job_match"]);
    expect(broadcast!.filters.some((f) => f.column === "read")).toBe(false);
    const lt = broadcast!.filters.find((f) => f.op === "lt" && f.column === "created_at");
    const ageDays = (Date.now() - new Date(String(lt!.value)).getTime()) / DAY;
    expect(ageDays).toBeGreaterThan(13.9);
    expect(ageDays).toBeLessThan(14.1);
  });
});
