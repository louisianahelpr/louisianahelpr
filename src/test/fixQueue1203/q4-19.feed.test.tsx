/**
 * Fix queue 1203, packet Q4-19, JOB-544: one new chat message counted as 2 on the Inbox icon, the app badge and the
 * Declutter bell (Messages counted the unread thread, the bell counted its type 'message' notice). Messages owns
 * message alerts now: the bell's two reads skip type 'message' and a live 'message' row never joins the bell's list
 * or count (it still chimes).
 *
 * Review round: a job status row (is_system) also lands as type 'message', titled 'Job update'. Messages leaves
 * system rows out of its count, so the bell keeps those (both reads and the live feed). A chat-message row that
 * arrives twice chimes once.
 *
 * @mutate src/components/notificationPanel/notificationFeed.ts |     .eq("user_id", userId)\n    .or(BELL_ROWS_FILTER)\n    .eq("read", false) |     .eq("user_id", userId)\n    .eq("read", false)
 * @mutate src/components/notificationPanel/notificationFeed.ts |       if (bellSkips(n)) { |       if (false) {
 * @mutate src/components/notificationPanel/notificationFeed.ts |   n.type === BELL_SKIPS_TYPE && n.title !== BELL_KEEPS_MESSAGE_TITLE; |   n.type === BELL_SKIPS_TYPE;
 * @mutate src/components/notificationPanel/notificationFeed.ts |         if (announcedSkips.has(n.id)) return; |         if (false) return;
 *
 * JOB-550: a "Job cancelled" written as 'warning' (notify_on_job_update, the back-out "Don't go", the bank and block
 * cancels) or 'info' (create-payment's support refund) is filed under job_updates, the switch "Changes to my jobs",
 * like poster_cancel_job's own row. Behaviour proof: src/test/pglite/jobCancelledFollowsJobSwitch.pglite.mjs (3x,
 * red with NEW_MIGRATION=skip and on both mutants below).
 * @mutate supabase/migrations/20261208013948_job_cancelled_follows_job_switch.sql |          OR (NEW.type IN ('warning', 'info') AND NEW.title = 'Job cancelled')) |          OR (NEW.type IN ('warning') AND NEW.title = 'Job cancelled'))
 * @mutate supabase/migrations/20261208013948_job_cancelled_follows_job_switch.sql |        SET match_type = 'job_updates' |        SET match_type = 'warning'
 * @mutate src/lib/i18n/enNotifPrefs.ts | "Dispute and cancellation alerts come under Changes to my jobs." | "Dispute alerts come under Changes to my jobs."
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { Notification } from "@/components/notificationPanel/types";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readdirSync } from "../helpers/trackedFiles";
import { blankSqlComments } from "../helpers/blankNonCode";

type Call = { method: string; args: unknown[] };
const reads: Call[][] = [];
let realtime: ((payload: { new: unknown }) => void) | null = null;

vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const calls: Call[] = [];
    reads.push(calls);
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq", "or", "order"]) q[k] = (...args: unknown[]) => { calls.push({ method: k, args }); return q; };
    q.limit = async () => ({ data: [], error: null, count: 0 });
    q.then = undefined;
    return q;
  };
  return { supabase: { from: () => chain() } };
});
vi.mock("@/lib/userRealtimeBus", () => ({
  // The feed also listens for notice UPDATEs (DEC-459, Q4-48); this test drives the INSERT listener only.
  subscribeUserRealtime: (_u: string, key: string, handler: (payload: { new: unknown }) => void) => {
    if (key !== "notifications:insert") return () => {};
    realtime = handler;
    return () => { realtime = null; };
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import {
  __resetNotificationFeedLoad,
  BELL_SKIPS_TYPE,
  loadNotificationFeed,
  onNotificationArrival,
  useNotificationFeed,
} from "@/components/notificationPanel/notificationFeed";
import { __resetNotificationStore, bellUnreadCount, getNotificationSnapshot, setNotificationUser } from "@/components/notificationPanel/notificationStore";

const U = "11111111-1111-1111-1111-111111111111";
const row = (id: string, type: string, title = "t"): Notification =>
  ({ id, user_id: U, type, title, message: "m", read: false, created_at: new Date().toISOString(), link: null }) as unknown as Notification;

beforeEach(() => {
  reads.length = 0;
  realtime = null;
  __resetNotificationFeedLoad();
  __resetNotificationStore();
  setNotificationUser(U);
});
afterEach(() => cleanup());

describe("JOB-544: a chat message counts once, in Messages, not again on the bell", () => {
  it("JOB-544: both bell reads (the unread page with its count, and the recent page) skip chat 'message' rows but keep 'Job update' rows", async () => {
    await loadNotificationFeed(U);
    expect(reads.length).toBe(2);
    for (const calls of reads) {
      expect(calls).toContainEqual({ method: "or", args: ['type.neq.message,title.eq."Job update"'] });
      expect(calls.some((c) => c.method === "neq" && c.args[0] === "type")).toBe(false);
    }
    expect(BELL_SKIPS_TYPE).toBe("message");
  });

  it("JOB-544 review: a live 'message' row titled 'Job update' (a job status row Messages does not count) joins the bell list and count", async () => {
    const { unmount } = renderHook(() => useNotificationFeed(U));
    await act(async () => { await loadNotificationFeed(U); });
    const before = bellUnreadCount(getNotificationSnapshot());
    act(() => realtime!({ new: row("s1", "message", "Job update") }));
    expect(getNotificationSnapshot().notifications.some((n) => n.id === "s1")).toBe(true);
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(before + 1);
    unmount();
  });

  it("JOB-544 review: a chat 'message' row delivered twice chimes once", async () => {
    const heard: string[] = [];
    const off = onNotificationArrival((n) => heard.push(n.id));
    const { unmount } = renderHook(() => useNotificationFeed(U));
    await act(async () => { await loadNotificationFeed(U); });
    act(() => realtime!({ new: row("m2", "message") }));
    act(() => realtime!({ new: row("m2", "message") }));
    expect(heard.filter((id) => id === "m2")).toHaveLength(1);
    off();
    unmount();
  });

  it("JOB-544: a live 'message' row still chimes but adds nothing to the bell's list or count; other rows still do", async () => {
    const heard: string[] = [];
    const off = onNotificationArrival((n) => heard.push(n.id));
    const { unmount } = renderHook(() => useNotificationFeed(U));
    expect(realtime).toBeTypeOf("function");
    await act(async () => { await loadNotificationFeed(U); });
    const before = bellUnreadCount(getNotificationSnapshot());
    act(() => realtime!({ new: row("m1", "message") }));
    expect(getNotificationSnapshot().notifications.some((n) => n.id === "m1")).toBe(false);
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(before);
    expect(heard).toContain("m1");
    act(() => realtime!({ new: row("j1", "job_updates") }));
    expect(getNotificationSnapshot().notifications.some((n) => n.id === "j1")).toBe(true);
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(before + 1);
    off();
    unmount();
  });
});

describe("JOB-550: every job cancellation follows Changes to my jobs, and the footer says so", () => {
  const MIG_DIR = resolve(__dirname, "../../../supabase/migrations");
  const migrations = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort()
    .map((f) => blankSqlComments(readFileSync(resolve(MIG_DIR, f), "utf8")));
  const newest = (re: RegExp): string => {
    let found = "";
    for (const sql of migrations) for (const m of sql.matchAll(re)) found = m[0];
    return found;
  };

  it("JOB-550: a 'warning' or 'info' Job cancelled is filed under job_updates, and keeps its email (none) and its reminder", () => {
    expect(migrations.length).toBeGreaterThan(100);
    const refile = newest(/CREATE\s+TRIGGER\s+aa_notifications_job_notice_type\b[^;]*;/gi).replace(/\s+/g, " ");
    expect(refile).toContain("OR (NEW.type IN ('warning', 'info') AND NEW.title = 'Job cancelled')");
    expect(refile).toContain("AND COALESCE(NEW.link, '') NOT LIKE '/declutter%'");
    const body = newest(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.notifications_job_notice_type\s*\([\s\S]*?AS\s+(\$[A-Za-z_]*\$)[\s\S]*?\1/gi);
    expect(body).toMatch(/IF NEW\.title = 'Job cancelled' THEN\s+PERFORM set_config\('app\.job_cancel_refiled', NEW\.id::text, true\);/);
    expect(body).toMatch(/NEW\.type := 'job_updates'/);
    const email = newest(/CREATE\s+TRIGGER\s+trg_email_jobs_notice\b[^;]*;/gi).replace(/\s+/g, " ");
    expect(email).toContain("AND COALESCE(current_setting('app.job_cancel_refiled', true), '') IS DISTINCT FROM NEW.id::text");
    expect(newest(/SET match_type = '\w+'\s+WHERE kind = 'job_cancelled'/g)).toMatch(/'job_updates'/);
  });

  it("JOB-550 footer: disputes and cancellations come under Changes to my jobs, in English and Spanish", async () => {
    const { enNotifPrefs } = await import("@/lib/i18n/enNotifPrefs");
    const { esNotifPrefs } = await import("@/lib/i18n/esNotifPrefs");
    expect(`${enNotifPrefs["np.footer.safety"]} ${enNotifPrefs["np.footer.auth"]}`)
      .toBe("Dispute and cancellation alerts come under Changes to my jobs. Password and sign-in emails always send.");
    expect(enNotifPrefs["np.footer.safety"]).toContain(enNotifPrefs["np.l.job_updates"]);
    expect(esNotifPrefs["np.footer.safety"]).toBe("Los avisos de disputas y cancelaciones llegan en Cambios en mis trabajos.");
    expect(esNotifPrefs["np.footer.safety"]).toContain(esNotifPrefs["np.l.job_updates"]);
  });
});
