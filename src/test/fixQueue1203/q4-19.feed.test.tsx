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
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { Notification } from "@/components/notificationPanel/types";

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
  subscribeUserRealtime: (_u: string, _key: string, handler: (payload: { new: unknown }) => void) => {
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

describe("JOB-550 (footer part): the settings footer says where dispute alerts really come", () => {
  it("JOB-550 footer: disputes come under Changes to my jobs, in English and Spanish", async () => {
    const { enNotifPrefs } = await import("@/lib/i18n/enNotifPrefs");
    const { esNotifPrefs } = await import("@/lib/i18n/esNotifPrefs");
    expect(enNotifPrefs["np.footer.safety"]).toBe("Safety alerts come under Account and safety alerts. Dispute alerts come under Changes to my jobs.");
    expect(enNotifPrefs["np.footer.safety"]).toContain(enNotifPrefs["np.l.job_updates"]);
    expect(esNotifPrefs["np.footer.safety"]).toContain(esNotifPrefs["np.l.job_updates"]);
  });
});
